import { setImmediate } from 'node:timers/promises'

import { cast } from '@olivierzal/api-core/testing'
import { type Mock, describe, expect, it, vi } from 'vitest'

import type { TemperatureRange } from '../../src/temperature-range.ts'
import {
  ClassicFanSpeed,
  ClassicHorizontal,
  ClassicOperationMode,
  ClassicVertical,
} from '../../src/constants.ts'
import { flattenFailures, NoChangesError } from '../../src/errors/index.ts'
import {
  type AtaGroup,
  combineAtaGroups,
} from '../../src/facades/ata-group-union.ts'
import {
  type ClassicGroupState,
  type Result,
  err,
  ok,
} from '../../src/types/index.ts'

const HEATING: ClassicGroupState = {
  FanSpeed: ClassicFanSpeed.moderate,
  OperationMode: ClassicOperationMode.heat,
  Power: true,
  SetTemperature: 21,
  VaneHorizontalDirection: ClassicHorizontal.auto,
  VaneVerticalDirection: ClassicVertical.auto,
}

const DELTA: ClassicGroupState = { SetTemperature: 22 }

const STILL_PENDING = 'still pending'

const LABELS = ['MELCloud Classic', 'MELCloud Home']

const HEATING_RANGE: TemperatureRange = { max: 31, min: 10 }
const COOLING_RANGE: TemperatureRange = { max: 31, min: 16 }

// A group whose read, member modes, range and write each test scripts:
// the combination is judged by what it asks of its groups and what it
// makes of their answers, whatever dialect would serve them.
interface GroupDouble {
  readonly getGroup: Mock<AtaGroup['getGroup']>
  readonly getMemberOperationModes: Mock<AtaGroup['getMemberOperationModes']>
  readonly getTemperatureRange: Mock<AtaGroup['getTemperatureRange']>
  readonly updateGroupState: Mock<AtaGroup['updateGroupState']>
}

const groupDouble = (state: ClassicGroupState = HEATING): GroupDouble => ({
  getGroup: vi.fn<AtaGroup['getGroup']>().mockResolvedValue(ok(state)),
  getMemberOperationModes: vi
    .fn<AtaGroup['getMemberOperationModes']>()
    .mockReturnValue([]),
  getTemperatureRange: vi
    .fn<AtaGroup['getTemperatureRange']>()
    .mockReturnValue(HEATING_RANGE),
  updateGroupState: vi.fn<AtaGroup['updateGroupState']>().mockResolvedValue(),
})

const rangedGroup = (range: TemperatureRange | null): GroupDouble => {
  const group = groupDouble()
  group.getTemperatureRange.mockReturnValue(range)
  return group
}

describe(combineAtaGroups, () => {
  it('folds the fields the groups agree on to their value, a divergent one to null', async () => {
    const combined = combineAtaGroups([
      groupDouble(),
      groupDouble({ ...HEATING, OperationMode: ClassicOperationMode.cool }),
    ])

    await expect(combined.getGroup()).resolves.toStrictEqual(
      ok({ ...HEATING, OperationMode: null }),
    )
  })

  it('keeps a field one group already reads as mixed at null', async () => {
    const combined = combineAtaGroups([
      groupDouble({ ...HEATING, Power: null }),
      groupDouble(),
    ])

    await expect(combined.getGroup()).resolves.toStrictEqual(
      ok({ ...HEATING, Power: null }),
    )
  })

  // The labels are the writes': a read that fails comes back as it is,
  // and so does what a read throws, below.
  it('answers the first failed read in group order as is, never a fold of the groups that answered', async () => {
    const classicFailure = err({ kind: 'network' })
    const homeFailure = err({ kind: 'unauthorized' })
    const classicGate: PromiseWithResolvers<Result<ClassicGroupState>> =
      Promise.withResolvers()
    const failingClassic = groupDouble()
    const failingHome = groupDouble()
    failingClassic.getGroup.mockReturnValue(classicGate.promise)
    failingHome.getGroup.mockResolvedValue(homeFailure)
    const read = combineAtaGroups(
      [groupDouble(), failingClassic, failingHome],
      { labels: LABELS },
    ).getGroup()
    // Every pending microtask runs first: the later group's failure has
    // settled before the earlier group's.
    await setImmediate()
    classicGate.resolve(classicFailure)

    await expect(read).resolves.toBe(classicFailure)
  })

  it('reads every group at once', async () => {
    const gate: PromiseWithResolvers<Result<ClassicGroupState>> =
      Promise.withResolvers()
    const first = groupDouble()
    const second = groupDouble()
    first.getGroup.mockReturnValue(gate.promise)
    const read = combineAtaGroups([first, second]).getGroup()

    expect(second.getGroup).toHaveBeenCalledExactlyOnceWith()

    gate.resolve(ok(HEATING))

    await expect(read).resolves.toStrictEqual(ok(HEATING))
  })

  // A failed read answers a `Result`; one that throws has no result to
  // rank among the others, and nothing to wait for.
  it('rejects with a read that throws, whatever its place, without waiting for the others', async () => {
    const thrown = new Error('No device found')
    const gate: PromiseWithResolvers<Result<ClassicGroupState>> =
      Promise.withResolvers()
    const pending = groupDouble()
    const throwing = groupDouble()
    pending.getGroup.mockReturnValue(gate.promise)
    throwing.getGroup.mockRejectedValue(thrown)
    const read = combineAtaGroups([pending, throwing], {
      labels: LABELS,
    }).getGroup()

    await expect(read).rejects.toBe(thrown)

    gate.resolve(ok(HEATING))
  })

  it('concatenates the member modes in group order, the filter passed to every group', () => {
    const first = groupDouble()
    const second = groupDouble()
    first.getMemberOperationModes.mockReturnValue([ClassicOperationMode.heat])
    second.getMemberOperationModes.mockReturnValue([
      ClassicOperationMode.cool,
      ClassicOperationMode.dry,
    ])

    expect(
      combineAtaGroups([first, second]).getMemberOperationModes({
        poweredOnly: true,
      }),
    ).toStrictEqual([
      ClassicOperationMode.heat,
      ClassicOperationMode.cool,
      ClassicOperationMode.dry,
    ])
    expect(first.getMemberOperationModes).toHaveBeenCalledWith({
      poweredOnly: true,
    })
    expect(second.getMemberOperationModes).toHaveBeenCalledWith({
      poweredOnly: true,
    })
  })

  it('answers the range every group answers, the mode passed to every group', () => {
    const first = rangedGroup({ ...COOLING_RANGE })
    const second = rangedGroup({ ...COOLING_RANGE })

    expect(
      combineAtaGroups([first, second]).getTemperatureRange(
        ClassicOperationMode.cool,
      ),
    ).toStrictEqual(COOLING_RANGE)
    expect(first.getTemperatureRange).toHaveBeenCalledWith(
      ClassicOperationMode.cool,
    )
    expect(second.getTemperatureRange).toHaveBeenCalledWith(
      ClassicOperationMode.cool,
    )
  })

  // One setpoint goes to every group: a range speaks for the house only
  // if it is every group's, whichever end they differ on and whatever
  // their order.
  it.each([
    { groups: [HEATING_RANGE, COOLING_RANGE], why: 'two lower ends' },
    { groups: [COOLING_RANGE, { max: 30, min: 16 }], why: 'two upper ends' },
    { groups: [HEATING_RANGE, null], why: 'a group that answers none' },
    { groups: [null, HEATING_RANGE], why: 'a first group that answers none' },
    { groups: [null, null], why: 'no group that answers one' },
  ])('answers no range over $why', ({ groups }) => {
    expect(
      combineAtaGroups(
        groups.map((range) => rangedGroup(range)),
      ).getTemperatureRange(),
    ).toBeNull()
  })

  it('sends the same delta to every group at once', async () => {
    const gate: PromiseWithResolvers<void> = Promise.withResolvers()
    const first = groupDouble()
    const second = groupDouble()
    first.updateGroupState.mockReturnValue(gate.promise)
    const write = combineAtaGroups([first, second]).updateGroupState(DELTA)

    expect(first.updateGroupState).toHaveBeenCalledWith(DELTA)
    expect(second.updateGroupState).toHaveBeenCalledWith(DELTA)

    gate.resolve()

    await expect(write).resolves.toBeUndefined()
  })

  it('lets every other write finish, then rethrows the one failure itself', async () => {
    const failure = new Error('Home refused the write')
    const gate: PromiseWithResolvers<void> = Promise.withResolvers()
    const failing = groupDouble()
    const pending = groupDouble()
    failing.updateGroupState.mockRejectedValue(failure)
    pending.updateGroupState.mockReturnValue(gate.promise)
    const write = combineAtaGroups([failing, pending]).updateGroupState(DELTA)
    // Every pending microtask runs first: a failure that did not wait for
    // the other write would have settled the combined one by now, and
    // would win the race against the already resolved marker.
    await setImmediate()

    await expect(
      Promise.race([write, Promise.resolve(STILL_PENDING)]),
    ).resolves.toBe(STILL_PENDING)

    gate.resolve()

    await expect(write).rejects.toBe(failure)
  })

  it('bundles several failures into one AggregateError, in group order', async () => {
    const classicFailure = new Error('Classic refused the write')
    const homeFailure = new Error('Home refused the write')
    const classicGate: PromiseWithResolvers<void> = Promise.withResolvers()
    const failingClassic = groupDouble()
    const failingHome = groupDouble()
    failingClassic.updateGroupState.mockReturnValue(classicGate.promise)
    failingHome.updateGroupState.mockRejectedValue(homeFailure)
    const write = combineAtaGroups([
      failingClassic,
      failingHome,
    ]).updateGroupState(DELTA)
    // Every pending microtask runs first: the later group's failure has
    // settled before the earlier group's.
    await setImmediate()
    classicGate.reject(classicFailure)

    await expect(write).rejects.toStrictEqual(
      new AggregateError(
        [classicFailure, homeFailure],
        'Group update failed on groups',
      ),
    )
  })

  // What a host that names nothing gets is what the group threw, its
  // own bundle included: nothing reads it, nothing rebuilds it.
  it("rethrows a group's own bundle as it is where nothing names it", async () => {
    const bundle = new AggregateError(
      [new Error('first unit refused'), new Error('second unit refused')],
      'Group update failed on members',
    )
    const failing = groupDouble()
    failing.updateGroupState.mockRejectedValue(bundle)

    await expect(
      combineAtaGroups([groupDouble(), failing]).updateGroupState(DELTA),
    ).rejects.toBe(bundle)
  })

  it("counts a group's NoChangesError as success, as one group counts its members'", async () => {
    const unchanged = groupDouble()
    const other = groupDouble()
    unchanged.updateGroupState.mockRejectedValue(new NoChangesError(1))

    await expect(
      combineAtaGroups([unchanged, other]).updateGroupState({}),
    ).resolves.toBeUndefined()
    expect(other.updateGroupState).toHaveBeenCalledWith({})
  })

  // The failing group comes second: a label taken at the failure's place
  // among the failures, not at its group's, would read the first.
  it.each<[string, string[]]>([
    ['a label for each group', LABELS],
    ['more labels than groups', [...LABELS, 'a third account']],
  ])(
    'rethrows the one failure under the label of its group, given %s, the failure kept as cause',
    async (_name, labels) => {
      const failure = new Error('refused the write')
      const failing = groupDouble()
      failing.updateGroupState.mockRejectedValue(failure)

      await expect(
        combineAtaGroups([groupDouble(), failing], { labels }).updateGroupState(
          DELTA,
        ),
      ).rejects.toStrictEqual(
        new Error('MELCloud Home: refused the write', { cause: failure }),
      )
    },
  )

  it('names the failure of a group combined alone', async () => {
    const failure = new Error('refused the write')
    const failing = groupDouble()
    failing.updateGroupState.mockRejectedValue(failure)

    await expect(
      combineAtaGroups([failing], {
        labels: ['MELCloud Home'],
      }).updateGroupState(DELTA),
    ).rejects.toStrictEqual(
      new Error('MELCloud Home: refused the write', { cause: failure }),
    )
  })

  it('bundles several failures, each under the label of its group, in group order', async () => {
    const classicFailure = new Error('refused the write')
    const failingClassic = groupDouble()
    const failingHome = groupDouble()
    failingClassic.updateGroupState.mockRejectedValue(classicFailure)
    failingHome.updateGroupState.mockRejectedValue('raw refusal')

    await expect(
      combineAtaGroups([failingClassic, failingHome], {
        labels: LABELS,
      }).updateGroupState(DELTA),
    ).rejects.toStrictEqual(
      new AggregateError(
        [
          new Error('MELCloud Classic: refused the write', {
            cause: classicFailure,
          }),
          new Error('MELCloud Home: raw refusal', { cause: 'raw refusal' }),
        ],
        'Group update failed on groups',
      ),
    )
  })

  it('names each failure of a group that wrote to several units, that group keeping its own message', async () => {
    const first = new Error('first unit refused')
    const second = new Error('second unit refused')
    const failing = groupDouble()
    failing.updateGroupState.mockRejectedValue(
      new AggregateError([first, second], 'Group update failed on members'),
    )

    await expect(
      combineAtaGroups([groupDouble(), failing], {
        labels: LABELS,
      }).updateGroupState(DELTA),
    ).rejects.toStrictEqual(
      new AggregateError(
        [
          new Error('MELCloud Home: first unit refused', { cause: first }),
          new Error('MELCloud Home: second unit refused', { cause: second }),
        ],
        'Group update failed on members',
      ),
    )
  })

  // The shape the names exist for: every account fails, one of them on
  // several units. One entry for each group, the second a bundle of its
  // own, and no cause on the bundle that holds them.
  it('bundles one entry for each failed group, a group that wrote to several units as a bundle of its own', async () => {
    const classicFailure = new Error('refused the write')
    const first = new Error('first unit refused')
    const second = new Error('second unit refused')
    const failingClassic = groupDouble()
    const failingHome = groupDouble()
    failingClassic.updateGroupState.mockRejectedValue(classicFailure)
    failingHome.updateGroupState.mockRejectedValue(
      new AggregateError([first, second], 'Group update failed on members'),
    )
    const write = combineAtaGroups([failingClassic, failingHome], {
      labels: LABELS,
    }).updateGroupState(DELTA)

    await expect(write).rejects.toStrictEqual(
      new AggregateError(
        [
          new Error('MELCloud Classic: refused the write', {
            cause: classicFailure,
          }),
          new AggregateError(
            [
              new Error('MELCloud Home: first unit refused', { cause: first }),
              new Error('MELCloud Home: second unit refused', {
                cause: second,
              }),
            ],
            'Group update failed on members',
          ),
        ],
        'Group update failed on groups',
      ),
    )
    await expect(write).rejects.not.toHaveProperty('cause')
  })

  it('names the groups a shorter list reaches and keeps the failures of the others as they are', async () => {
    const classicFailure = new Error('Classic refused the write')
    const homeFailure = new Error('Home refused the write')
    const failingClassic = groupDouble()
    const failingHome = groupDouble()
    failingClassic.updateGroupState.mockRejectedValue(classicFailure)
    failingHome.updateGroupState.mockRejectedValue(homeFailure)
    const [outcome] = await Promise.allSettled([
      combineAtaGroups([failingClassic, failingHome], {
        labels: ['MELCloud Classic'],
      }).updateGroupState(DELTA),
    ])
    // A write that resolved has no reason: the clauses below fail on it.
    const { reason }: PromiseRejectedResult = cast(outcome)
    const [named, kept, ...others] = flattenFailures(reason)

    expect(named).toStrictEqual(
      new Error('MELCloud Classic: Classic refused the write', {
        cause: classicFailure,
      }),
    )
    expect(kept).toBe(homeFailure)
    expect(others).toStrictEqual([])
  })

  it('keeps the failure of a group with no label at its place as it is', async () => {
    const failure = new Error('refused the write')
    const failing = groupDouble()
    failing.updateGroupState.mockRejectedValue(failure)

    await expect(
      combineAtaGroups([groupDouble(), failing], {
        labels: ['MELCloud Classic'],
      }).updateGroupState(DELTA),
    ).rejects.toBe(failure)
  })

  it("still counts a labelled group's NoChangesError as success", async () => {
    const unchanged = groupDouble()
    unchanged.updateGroupState.mockRejectedValue(new NoChangesError(1))

    await expect(
      combineAtaGroups([unchanged, groupDouble()], {
        labels: LABELS,
      }).updateGroupState({}),
    ).resolves.toBeUndefined()
  })

  it('answers the all-null state, no member mode, no range and a resolved write over no group', async () => {
    const combined = combineAtaGroups([])

    await expect(combined.getGroup()).resolves.toStrictEqual(
      ok({
        FanSpeed: null,
        OperationMode: null,
        Power: null,
        SetTemperature: null,
        VaneHorizontalDirection: null,
        VaneVerticalDirection: null,
      }),
    )
    expect(
      combined.getMemberOperationModes({ poweredOnly: false }),
    ).toStrictEqual([])
    expect(combined.getTemperatureRange()).toBeNull()
    await expect(combined.updateGroupState(DELTA)).resolves.toBeUndefined()
  })
})
