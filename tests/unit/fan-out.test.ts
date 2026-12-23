import { cast, createServerError } from '@olivierzal/api-core/testing'
import { describe, expect, it } from 'vitest'

import {
  flattenFailures,
  isKnownFailure,
  joinFailures,
  labelFailure,
  toError,
  UpdateRejectedError,
} from '../../src/errors/index.ts'
import {
  flattenFailures as publishedFlattenFailures,
  joinFailures as publishedJoinFailures,
} from '../../src/index.ts'

// What a thrown value that is no error says: a text or a number its own
// value, `undefined`, `null`, an object and a function their type
// alone. The object holds a word the message must not carry, under the
// very key an error is read by: a thrown object is never read for what
// it holds.
const THROWN_VALUES: [name: string, thrown: unknown, said: string][] = [
  ['a text', 'raw refusal', 'raw refusal'],
  ['a number', 503, '503'],
  ['undefined', undefined, 'a thrown undefined'],
  ['null', null, 'a thrown object'],
  ['an object', { message: 'hunter2', password: 'hunter2' }, 'a thrown object'],
  ['a function', (): string => 'refused', 'a thrown function'],
]

const CLASSIC = 'MELCloud Classic'
const HOME = 'MELCloud Home'
const MEMBERS_FAILED = 'Group update failed on members'
const GROUPS_FAILED = 'Group update failed on groups'

const REFUSED = new Error('refused')
const EMPTY = new AggregateError([], MEMBERS_FAILED)
const MEMBERS = new AggregateError([REFUSED], MEMBERS_FAILED)

// Two bundles that hold each other: no write of this SDK builds that,
// and a walk that followed it would never end.
const stageLoop = (): AggregateError => {
  const clocks = new AggregateError([REFUSED], 'Clocks failed')
  const loop = new AggregateError([clocks], MEMBERS_FAILED)
  clocks.errors.push(loop)
  return loop
}
const LOOP = stageLoop()

// What a walk goes into, one rule for flattening, joining and naming: a
// bundle that holds failures, one alone included, at each place that
// holds it. Not one that holds none, nor one met again inside itself.
// The loop is met again two levels down, and under a bundle that is no
// part of it: neither its parent nor the root tells it there, the whole
// way down does.
const BUNDLES: {
  readonly bundle: AggregateError
  readonly failures: readonly Error[]
  readonly name: string
  readonly said: string
}[] = [
  {
    bundle: MEMBERS,
    failures: [REFUSED],
    name: 'one failure',
    said: `${MEMBERS_FAILED}: refused`,
  },
  {
    bundle: new AggregateError([EMPTY, REFUSED], GROUPS_FAILED),
    failures: [EMPTY, REFUSED],
    name: 'a bundle of none',
    said: `${GROUPS_FAILED}: ${MEMBERS_FAILED}; refused`,
  },
  {
    bundle: new AggregateError([MEMBERS, MEMBERS], GROUPS_FAILED),
    failures: [REFUSED, REFUSED],
    name: 'one bundle at two places',
    said: `${GROUPS_FAILED}: refused`,
  },
  {
    bundle: new AggregateError([LOOP], GROUPS_FAILED),
    failures: [REFUSED, LOOP],
    name: 'a bundle met again inside itself',
    said: `${GROUPS_FAILED}: refused; ${MEMBERS_FAILED}`,
  },
]

describe.each(BUNDLES)(
  'a bundle that holds $name',
  ({ bundle, failures, said }) => {
    it('gives its failures one by one', () => {
      expect(flattenFailures(bundle)).toStrictEqual(failures)
    })

    it('says each distinct reason once', () => {
      expect(joinFailures(bundle).message).toBe(said)
    })

    it('names each of its failures', () => {
      expect(flattenFailures(labelFailure(bundle, HOME))).toStrictEqual(
        failures.map(
          (failure) =>
            new Error(`${HOME}: ${failure.message}`, { cause: failure }),
        ),
      )
    })
  },
)

describe(toError, () => {
  it.each<[string, Error]>([
    ['an error', new TypeError('fetch failed')],
    ['a bundle', MEMBERS],
  ])('hands %s back as itself', (_name, failure) => {
    expect(toError(failure)).toBe(failure)
  })

  it.each(THROWN_VALUES)(
    'makes an error of %s, under what it says, the value kept as cause',
    (_name, thrown, said) => {
      const failure = toError(thrown)

      expect(failure).toStrictEqual(new Error(said, { cause: thrown }))
      expect(failure).toHaveProperty('cause', thrown)
    },
  )
})

describe(flattenFailures, () => {
  it.each<[string, unknown]>([
    ['an error', REFUSED],
    ['a text', 'raw refusal'],
    ['null', null],
    ['a bundle that holds no failure', EMPTY],
  ])('gives %s as the one entry', (_name, thrown) => {
    expect(flattenFailures(thrown)).toStrictEqual([thrown])
  })

  // The bundle stands between two failures, and holds another: an order
  // that gave the plain failures first, or a walk one level deep, would
  // not answer this one.
  it('gives every failure of a bundle in order, the bundles inside it included', () => {
    const classic = new Error('Classic refused')
    const firstUnit = new Error('first unit refused')
    const firstClock = 'first clock refused'
    const secondClock = new Error('second clock refused')
    const last = new Error('refused last')
    const bundle = new AggregateError(
      [
        classic,
        new AggregateError(
          [
            firstUnit,
            new AggregateError([firstClock, secondClock], 'Clocks failed'),
          ],
          MEMBERS_FAILED,
        ),
        last,
      ],
      GROUPS_FAILED,
    )

    expect(flattenFailures(bundle)).toStrictEqual([
      classic,
      firstUnit,
      firstClock,
      secondClock,
      last,
    ])
  })
})

describe(joinFailures, () => {
  it.each<[string, Error]>([
    ['an error', new UpdateRejectedError({ Power: ['declined'] })],
    ['a bundle that holds no failure', EMPTY],
  ])('hands %s back as itself', (_name, failure) => {
    expect(joinFailures(failure)).toBe(failure)
  })

  it.each(THROWN_VALUES)(
    'makes an error of %s, under what it says',
    (_name, thrown, said) => {
      expect(joinFailures(thrown)).toStrictEqual(
        new Error(said, { cause: thrown }),
      )
    },
  )

  // The reasons are out of alphabetical order, and the one said twice
  // is said again after two others: a sort, or a pass that dropped only
  // a reason repeated at once, or kept its last place, would read
  // otherwise.
  it('says the bundle, then each distinct reason once, in order, the bundle kept as cause', () => {
    const bundle = new AggregateError(
      [
        new Error(`${HOME}: no answer`),
        new AggregateError(
          [
            new Error(`${CLASSIC}: refused`),
            'raw refusal',
            new Error(`${HOME}: no answer`),
          ],
          MEMBERS_FAILED,
        ),
      ],
      GROUPS_FAILED,
    )
    const joined = joinFailures(bundle)

    // A plain error, no bundle any more: read again, it is one failure.
    expect(joined).toStrictEqual(
      new Error(
        `${GROUPS_FAILED}: ${HOME}: no answer; ${CLASSIC}: refused; raw refusal`,
        { cause: bundle },
      ),
    )
    expect(joined.cause).toBe(bundle)
  })

  // The usual shape of an outage: every unit of a building fails for
  // the one reason. The bundle's message still opens the text.
  it('says the bundle and the one reason its failures share', () => {
    const bundle = new AggregateError(
      [new TypeError('fetch failed'), new TypeError('fetch failed')],
      MEMBERS_FAILED,
    )
    const joined = joinFailures(bundle)

    expect(joined.message).toBe(`${MEMBERS_FAILED}: fetch failed`)
    expect(joined.cause).toBe(bundle)
  })

  // A refusal by MELCloud Classic already spells its fields with the two
  // separators the joined message uses: the message stays readable, and
  // the failures are told apart on `cause`, never by splitting the text.
  it('keeps a reason that holds the separators as it is', () => {
    const bundle = new AggregateError(
      [
        new UpdateRejectedError({
          Power: ['declined'],
          SetTemperature: ['out of range', 'not a number'],
        }),
        new Error('no answer'),
      ],
      GROUPS_FAILED,
    )

    expect(joinFailures(bundle).message).toBe(
      `${GROUPS_FAILED}: Power: declined; SetTemperature: out of range, not a number; no answer`,
    )
  })
})

describe(labelFailure, () => {
  // The failure itself is the cause, its class and its fields with it.
  // A label goes on whatever the message opens on already: a failure
  // named twice says both names.
  it.each<[name: string, failure: Error, said: string]>([
    [
      'a refused update',
      new UpdateRejectedError({ Power: ['declined'] }),
      'Power: declined',
    ],
    ['a plain error', REFUSED, 'refused'],
    [
      'an error that opens on that label already',
      new Error(`${CLASSIC}: refused`),
      `${CLASSIC}: refused`,
    ],
  ])(
    'opens the message of %s on the label and keeps it as cause',
    (_name, failure, said) => {
      const labelled = labelFailure(failure, CLASSIC)

      expect(labelled).toStrictEqual(
        new Error(`${CLASSIC}: ${said}`, { cause: failure }),
      )
      expect(labelled.cause).toBe(failure)
    },
  )

  it.each(THROWN_VALUES)(
    'names %s by what it says, the value kept as cause',
    (_name, thrown, said) => {
      const labelled = labelFailure(thrown, HOME)

      expect(labelled).toStrictEqual(
        new Error(`${HOME}: ${said}`, { cause: thrown }),
      )
      expect(labelled).toHaveProperty('cause', thrown)
    },
  )

  it('names each failure of a bundle, the bundles inside it included, each bundle keeping its own message', () => {
    const first = new Error('first unit refused')
    const second = new Error('second unit refused')
    const third = new Error('first clock refused')
    const fourth = new Error('second clock refused')
    const clocks = new AggregateError([third, fourth], 'Clocks failed')
    const members = new AggregateError([second, clocks], MEMBERS_FAILED)
    const bundle = new AggregateError([first, members], GROUPS_FAILED)
    const labelled = labelFailure(bundle, HOME)
    const namedClocks = new AggregateError(
      [
        new Error(`${HOME}: first clock refused`, { cause: third }),
        new Error(`${HOME}: second clock refused`, { cause: fourth }),
      ],
      'Clocks failed',
    )
    const namedMembers = new AggregateError(
      [
        new Error(`${HOME}: second unit refused`, { cause: second }),
        namedClocks,
      ],
      MEMBERS_FAILED,
    )

    expect(labelled).toStrictEqual(
      new AggregateError(
        [
          new Error(`${HOME}: first unit refused`, { cause: first }),
          namedMembers,
        ],
        GROUPS_FAILED,
      ),
    )

    // The bundles are built anew around the named failures, with no
    // cause of their own, and those the write threw are left as they
    // were.
    const { errors }: { readonly errors: readonly unknown[] } = cast(labelled)

    expect(labelled).not.toHaveProperty('cause')
    expect(errors.at(-1)).not.toHaveProperty('cause')
    expect(bundle.errors).toStrictEqual([first, members])
    expect(members.errors).toStrictEqual([second, clocks])
    expect(clocks.errors).toStrictEqual([third, fourth])
  })

  it('names a bundle that holds no failure by its message, the bundle kept as cause', () => {
    const labelled = labelFailure(EMPTY, HOME)

    expect(labelled).toStrictEqual(
      new Error(`${HOME}: ${MEMBERS_FAILED}`, { cause: EMPTY }),
    )
    expect(labelled.cause).toBe(EMPTY)
  })

  // What keeps a host's log on one line: the core judges a failure by
  // its whole chain of causes, so a label hides nothing from it.
  it.each<[string, unknown]>([
    ['a refused update', new UpdateRejectedError({ Power: ['declined'] })],
    ['an error status', createServerError(503)],
    ['a transport failure', new TypeError('fetch failed')],
  ])('leaves %s a failure the core has a class for', (_name, failure) => {
    expect(isKnownFailure(labelFailure(failure, HOME))).toBe(true)
  })
})

describe('the fan-out helpers at the package root', () => {
  it.each<[string, unknown, unknown]>([
    ['flattenFailures', publishedFlattenFailures, flattenFailures],
    ['joinFailures', publishedJoinFailures, joinFailures],
  ])('publishes %s', (_name, atRoot, local) => {
    expect(atRoot).toBe(local)
  })

  // Internal by verdict: a host names its groups to the combination,
  // which labels their failures where each write's place is known.
  it.each(['labelFailure', 'toError'])('keeps %s to the SDK', async (name) => {
    await expect(import('../../src/index.ts')).resolves.not.toHaveProperty(name)
  })
})
