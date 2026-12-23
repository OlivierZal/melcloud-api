import { cast, defined, mock } from '@olivierzal/api-core/testing'
import { describe, expect, it, vi } from 'vitest'

import type { ClassicAPIAdapter, SyncCallback } from '../../src/api/index.ts'
import {
  ClassicDeviceType,
  ClassicFanSpeed,
  ClassicHorizontal,
  ClassicOperationMode,
  ClassicOperationModeZone,
  ClassicVertical,
} from '../../src/constants.ts'
import {
  type ClassicDevice,
  ClassicRegistry,
} from '../../src/entities/index.ts'
import {
  EntityNotFoundError,
  NoChangesError,
  UpdateRejectedError,
} from '../../src/errors/index.ts'
import { ClassicBuildingFacade } from '../../src/facades/classic-building.ts'
import { ClassicDeviceAtaFacade } from '../../src/facades/classic-device-ata.ts'
import { ClassicDeviceAtwFacade } from '../../src/facades/classic-device-atw.ts'
import { ClassicDeviceErvFacade } from '../../src/facades/classic-device-erv.ts'
import { combineFlags } from '../../src/facades/classic-flag-bits.ts'
import {
  classicAtwFlags,
  classicErvFlags,
} from '../../src/facades/classic-flags.ts'
import {
  type ClassicDeviceFacade,
  ClassicAreaFacade,
  ClassicFloorFacade,
  isClassicAtaFacade,
  isClassicAtwFacade,
  isClassicErvFacade,
} from '../../src/facades/index.ts'
import { Temporal } from '../../src/temporal.ts'
import {
  type ClassicEnergyDataAta,
  type ClassicEnergyDataAtw,
  type ClassicGroupState,
  type ClassicListDeviceDataAta,
  type ClassicSetDeviceDataAtw,
  type ClassicSetDevicePostData,
  err,
  ok,
} from '../../src/types/index.ts'
import {
  assertClassicDeviceType,
  classicAreaData,
  classicAtaDevice,
  classicAtaDeviceData,
  classicAtwDevice,
  classicAtwDeviceData,
  classicBuildingAreaData,
  classicBuildingData,
  classicErvDevice,
  classicFloorData,
  classicFrostProtectionResponse,
  classicHolidayModeResponse,
  classicReportData,
  createMockClassicApi,
  populatedClassicRegistry,
} from '../classic-fixtures.ts'
import { matchObject, okValue } from '../helpers.ts'

const createRegistry = (): ClassicRegistry =>
  populatedClassicRegistry({
    areas: [classicAreaData()],
    buildings: [classicBuildingData({ HMDefined: true })],
    devices: [
      classicAtaDevice({
        Device: classicAtaDeviceData({
          OperationMode: ClassicOperationMode.heat,
        }),
      }),
      classicAtwDevice({
        Device: classicAtwDeviceData({ SetTemperatureZone2: 22 }),
      }),
      classicErvDevice(),
    ],
    floors: [classicFloorData()],
  })

interface FacadeContext<T> {
  api: ClassicAPIAdapter
  facade: T
  registry: ClassicRegistry
}

const buildFacade = <TFacade, TInstance>(
  ctor: new (api: ClassicAPIAdapter, instance: TInstance) => TFacade,
  resolveInstance: (registry: ClassicRegistry) => TInstance,
  apiOverrides?: Partial<ClassicAPIAdapter>,
): FacadeContext<TFacade> => {
  const registry = createRegistry()
  const api = createMockClassicApi({ ...apiOverrides, registry })
  return { api, facade: new ctor(api, resolveInstance(registry)), registry }
}

const createBuildingFacade = (
  apiOverrides?: Partial<ClassicAPIAdapter>,
): FacadeContext<ClassicBuildingFacade> =>
  buildFacade(
    ClassicBuildingFacade,
    (registry) => defined(registry.buildings.getById(1)),
    apiOverrides,
  )

// What a facade asked of the API client, whatever the member: a read that
// answers from the registry asks nothing.
const calledMembers = (api: object): string[] =>
  Object.entries(api)
    .filter(
      ([, member]) => vi.isMockFunction(member) && member.mock.calls.length > 0,
    )
    .map(([name]) => name)

const createFloorFacade = (): FacadeContext<ClassicFloorFacade> =>
  buildFacade(ClassicFloorFacade, (registry) =>
    defined(registry.floors.getById(10)),
  )

const createAreaFacade = (
  apiOverrides?: Partial<ClassicAPIAdapter>,
): FacadeContext<ClassicAreaFacade> =>
  buildFacade(
    ClassicAreaFacade,
    (registry) => defined(registry.areas.getById(100)),
    apiOverrides,
  )

const createAtaFacade = (
  apiOverrides?: Partial<ClassicAPIAdapter>,
): FacadeContext<ClassicDeviceAtaFacade> =>
  buildFacade(
    ClassicDeviceAtaFacade,
    (registry) => {
      const instance = defined(registry.devices.getById(1000))
      assertClassicDeviceType(instance, ClassicDeviceType.Ata)
      return instance
    },
    apiOverrides,
  )

// A facade over a lone ATA device with tailored list data — lets the group
// projection be exercised for fan speeds the default fixture never carries.
const buildAtaFacade = (
  overrides: Partial<ClassicListDeviceDataAta>,
): ClassicDeviceAtaFacade => {
  const registry = populatedClassicRegistry({
    areas: [classicAreaData()],
    buildings: [classicBuildingData({ HMDefined: true })],
    devices: [classicAtaDevice({ Device: classicAtaDeviceData(overrides) })],
    floors: [classicFloorData()],
  })
  const instance = defined(registry.devices.getById(1000))
  assertClassicDeviceType(instance, ClassicDeviceType.Ata)
  return new ClassicDeviceAtaFacade(
    createMockClassicApi({ registry }),
    instance,
  )
}

const createAtwFacade = (
  apiOverrides?: Partial<ClassicAPIAdapter>,
): FacadeContext<ClassicDeviceAtwFacade> =>
  buildFacade(
    ClassicDeviceAtwFacade,
    (registry) => {
      const instance = defined(registry.devices.getById(1001))
      assertClassicDeviceType(instance, ClassicDeviceType.Atw)
      return instance
    },
    apiOverrides,
  )

const createErvFacade = (
  apiOverrides?: Partial<ClassicAPIAdapter>,
): FacadeContext<ClassicDeviceErvFacade> =>
  buildFacade(
    ClassicDeviceErvFacade,
    (registry) => {
      const instance = defined(registry.devices.getById(1002))
      assertClassicDeviceType(instance, ClassicDeviceType.Erv)
      return instance
    },
    apiOverrides,
  )

const atwSetValuesResponse = (
  overrides: Record<string, unknown> = {},
): Partial<ClassicAPIAdapter> => ({
  updateValues: cast(
    vi
      .fn<ClassicAPIAdapter['updateValues']>()
      .mockResolvedValue(
        mock<ClassicSetDeviceDataAtw>({
          DeviceType: ClassicDeviceType.Atw,
          EffectiveFlags: 0x1,
          ForcedHotWaterMode: false,
          LastCommunication: '',
          NextCommunication: '',
          Offline: false,
          OperationModeZone1: 0,
          OperationModeZone2: 0,
          Power: true,
          SetCoolFlowTemperatureZone1: 20,
          SetCoolFlowTemperatureZone2: 20,
          SetHeatFlowTemperatureZone1: 40,
          SetHeatFlowTemperatureZone2: 40,
          SetTankWaterTemperature: 50,
          SetTemperatureZone1: 22,
          SetTemperatureZone2: 22,
          ...overrides,
        }),
      ),
  ),
})

const createZone2Facade = (
  deviceOverrides: Record<string, unknown> = {},
  apiOverrides?: Partial<ClassicAPIAdapter>,
): {
  api: ClassicAPIAdapter
  facade: ClassicDeviceAtwFacade
  registry: ClassicRegistry
} => {
  const registry = populatedClassicRegistry({
    areas: [classicAreaData()],
    buildings: [classicBuildingData({ HMDefined: true })],
    devices: [
      classicAtwDevice({
        Device: classicAtwDeviceData({ HasZone2: true, ...deviceOverrides }),
      }),
    ],
    floors: [classicFloorData()],
  })
  const api = createMockClassicApi({ ...apiOverrides, registry })
  const instance = defined(registry.devices.getById(1001))
  assertClassicDeviceType(instance, ClassicDeviceType.Atw)
  return { api, facade: new ClassicDeviceAtwFacade(api, instance), registry }
}

describe('building facade', () => {
  it('returns building data', () => {
    const { facade } = createBuildingFacade()

    expect(facade.data.FPDefined).toBe(true)
  })

  it('returns devices by building', () => {
    const { facade } = createBuildingFacade()

    expect(facade.devices).toHaveLength(3)
  })

  it('fetches building data', async () => {
    const { api, facade } = createBuildingFacade()
    const data = await facade.fetch()

    expect(data.FPDefined).toBe(true)
    expect(api.fetch).toHaveBeenCalledWith()
  })

  it('calls updatePower', async () => {
    const { api, facade } = createBuildingFacade()
    await facade.updatePower(true)

    expect(api.updatePower).toHaveBeenCalledWith(expect.any(Object))
  })

  it('folds a false power acknowledgment into UpdateRejectedError', async () => {
    const { facade } = createBuildingFacade({
      updatePower: vi
        .fn<ClassicAPIAdapter['updatePower']>()
        .mockResolvedValue(false),
    })

    await expect(facade.updatePower(true)).rejects.toThrow(UpdateRejectedError)
  })

  it('calls getErrorLog', async () => {
    const { facade } = createBuildingFacade()

    expect(okValue(await facade.getErrorLog({}))).toStrictEqual({ entries: [] })
  })

  it('calls getSignalStrength', async () => {
    const { api, facade } = createBuildingFacade()
    const value = okValue(await facade.getSignalStrength(12))

    expect(value).toHaveProperty('series')
    expect(api.getSignal).toHaveBeenCalledWith(expect.any(Object))
  })

  it('formats the raw minute labels as clock labels', async () => {
    const { facade } = createBuildingFacade({
      getSignal: vi
        .fn<ClassicAPIAdapter['getSignal']>()
        .mockResolvedValue(
          ok(classicReportData({ Labels: ['0', '30', '59', 'total'] })),
        ),
      locale: 'fr-FR',
    })

    const { labels } = okValue(await facade.getSignalStrength(12))

    // Bare minutes anchor on the requested hour; non-minutes pass through.
    expect(labels).toStrictEqual(['12:00', '12:30', '12:59', 'total'])
  })

  it('covers the whole of today hour by hour when no hour is given', async () => {
    vi.spyOn(Temporal.Now, 'plainTimeISO').mockReturnValue(
      new Temporal.PlainTime(2),
    )
    try {
      const { api, facade } = createBuildingFacade()
      okValue(await facade.getSignalStrength())

      expect(api.getSignal).toHaveBeenCalledTimes(3)
      expect(
        vi
          .mocked(api.getSignal)
          .mock.calls.map(([{ postData }]) => postData.hour),
      ).toStrictEqual([0, 1, 2])
    } finally {
      vi.mocked(Temporal.Now.plainTimeISO).mockRestore()
    }
  })

  it('calls getTiles without selection', async () => {
    const { facade } = createBuildingFacade()
    const value = okValue(await facade.getTiles())

    expect(value).toHaveProperty('Tiles')
  })

  it('calls getTiles with device selection', async () => {
    const { facade, registry } = createBuildingFacade()
    const device = defined(registry.devices.getById(1000))
    assertClassicDeviceType(device, ClassicDeviceType.Ata)
    const value = okValue(await facade.getTiles(device))

    expect(value).toHaveProperty('Tiles')
  })

  it('calls notifySync', async () => {
    const onSync = vi.fn<SyncCallback>().mockResolvedValue()
    const { facade } = createBuildingFacade({ notifySync: onSync })
    await facade.notifySync()

    expect(onSync).toHaveBeenCalledWith(expect.any(Object))
  })
})

describe('building facade frost protection', () => {
  it('sets frost protection', async () => {
    const { api, facade } = createBuildingFacade()
    await facade.getFrostProtection()
    await facade.updateFrostProtection({ isEnabled: true, max: 14, min: 6 })

    expect(api.updateFrostProtection).toHaveBeenCalledWith(expect.any(Object))
  })

  it('throws UpdateRejectedError when the wire rejects the settings', async () => {
    const { api, facade } = createBuildingFacade()
    await facade.getFrostProtection()
    vi.mocked(api.updateFrostProtection).mockResolvedValue({
      AttributeErrors: { MinTemperature: ['Too low'] },
      Success: false,
    })

    await expect(
      facade.updateFrostProtection({ isEnabled: true, max: 14, min: 6 }),
    ).rejects.toThrow(UpdateRejectedError)
  })

  it('rethrows a wire rejection from updateGroupState untouched', async () => {
    const { api, facade } = createBuildingFacade()
    vi.mocked(api.updateGroupState).mockResolvedValue({
      AttributeErrors: { Power: ['nope'] },
      Success: false,
    })

    await expect(facade.updateGroupState({ Power: true })).rejects.toThrow(
      UpdateRejectedError,
    )
  })
})

describe('building facade holiday mode', () => {
  it('projects the window onto UTC components on the wire', async () => {
    const { api, facade } = createBuildingFacade({ timezone: 'Europe/Paris' })
    await facade.getHolidayMode()
    // Paris summer wall clock (UTC+2): midnight locally is 22:00 UTC
    // the previous day — a projection that drops the zone cannot pass.
    await facade.updateHolidayMode({
      endDate: '2024-06-15T00:00',
      isEnabled: true,
      startDate: '2024-06-01T00:00',
    })
    const call = vi.mocked(api.updateHolidayMode).mock.lastCall?.[0]

    expect(call).toBeDefined()

    expect(defined(call).postData.StartDate).toStrictEqual({
      Day: 31,
      Hour: 22,
      Minute: 0,
      Month: 5,
      Second: 0,
      Year: 2024,
    })
    expect(defined(call).postData.EndDate).toStrictEqual({
      Day: 14,
      Hour: 22,
      Minute: 0,
      Month: 6,
      Second: 0,
      Year: 2024,
    })
  })
})

// Post-condition contract: facade write methods that mutate server
// state must refresh the registry (`updatePower` does so via
// @classicUpdateDevices + @syncDevices; `updateFrostProtection` /
// `updateHolidayMode` do so via @classicFetchDevices({when:'after'})
// because the response carries no device value to apply locally).
// Regression guard for the bug class fixed after
// OlivierZal/com.melcloud#1281 (silent local-state drift). The
// downstream onSync notification from api.fetch() is covered by the
// ClassicAPI contract tests.
describe('facade write methods refresh registry', () => {
  it('updatePower fires onSync directly', async () => {
    const onSync = vi.fn<SyncCallback>().mockResolvedValue()
    const { facade } = createBuildingFacade({ notifySync: onSync })
    await facade.updatePower(true)

    expect(onSync).toHaveBeenCalledWith(expect.objectContaining({}))
  })

  it('updateFrostProtection refreshes via api.fetch()', async () => {
    const { api, facade } = createBuildingFacade()
    await facade.getFrostProtection()
    vi.mocked(api.fetch).mockClear()
    await facade.updateFrostProtection({ isEnabled: true, max: 14, min: 6 })

    expect(api.fetch).toHaveBeenCalledTimes(1)
  })

  it('updateHolidayMode refreshes via api.fetch()', async () => {
    const { api, facade } = createBuildingFacade()
    await facade.getHolidayMode()
    vi.mocked(api.fetch).mockClear()
    await facade.updateHolidayMode({
      endDate: '2024-06-15',
      isEnabled: true,
      startDate: '2024-06-01',
    })

    expect(api.fetch).toHaveBeenCalledTimes(1)
  })
})

const sentGroupState = (api: ClassicAPIAdapter): ClassicGroupState =>
  defined(vi.mocked(api.updateGroupState).mock.lastCall?.[0]).postData.State

const ataSetpoints = (registry: ClassicRegistry): number[] =>
  registry
    .getDevicesByType(ClassicDeviceType.Ata)
    .map(({ data: { SetTemperature: setpoint } }) => setpoint)

describe('building facade group', () => {
  // Every zone kind reads its own units, and asks MELCloud nothing: its
  // group endpoint fails for some buildings whose units it lists well.
  it.each([
    { create: createBuildingFacade, kind: 'building' },
    { create: createFloorFacade, kind: 'floor' },
    { create: createAreaFacade, kind: 'area' },
  ])(
    'reads the group of a $kind off its units, with no request',
    async ({ create }) => {
      const { api, facade } = create()

      await expect(facade.getGroup()).resolves.toMatchObject({
        ok: true,
        value: { OperationMode: ClassicOperationMode.heat, Power: true },
      })
      expect(calledMembers(api)).toStrictEqual([])
    },
  )

  // A member's snapshot is the body of its next write: what a read hands
  // out is the caller's own.
  it('hands out a state of its own', async () => {
    const { facade } = createBuildingFacade()
    const first = okValue(await facade.getGroup())
    const second = okValue(await facade.getGroup())

    expect(second).toStrictEqual(first)
    expect(second).not.toBe(first)
  })

  it('calls updateGroupState', async () => {
    const { api, facade } = createBuildingFacade()
    await facade.updateGroupState({ Power: true })

    expect(api.updateGroupState).toHaveBeenCalledWith(expect.any(Object))
  })

  // The group endpoint hands ONE state to every unit of the zone, and a
  // unit drops a setpoint off the half degree: the state goes out on
  // the grid a device write uses, and the models take what was sent.
  it('puts the setpoint of a group write on the half degree, on the wire and in the models', async () => {
    const { api, facade, registry } = createBuildingFacade()
    await facade.updateGroupState({ Power: true, SetTemperature: 18.4 })

    expect(sentGroupState(api)).toStrictEqual({
      Power: true,
      SetTemperature: 18.5,
    })
    expect(ataSetpoints(registry)).toStrictEqual([18.5])
  })

  it('leaves a group write that names no setpoint as it is', async () => {
    const { api, facade } = createBuildingFacade()
    await facade.updateGroupState({ Power: true, SetTemperature: null })

    expect(sentGroupState(api)).toStrictEqual({
      Power: true,
      SetTemperature: null,
    })
  })

  it('propagates an updateGroupState transport failure untouched', async () => {
    const { facade } = createBuildingFacade({
      updateGroupState: vi
        .fn<ClassicAPIAdapter['updateGroupState']>()
        .mockRejectedValue(new Error('fail')),
    })

    await expect(facade.updateGroupState({ Power: true })).rejects.toThrow(
      'fail',
    )
  })
})

// A building zone over air-to-air units of its own, each listed with
// what a test gives it: the range a zone answers is a fold of what its
// units advertise, and its write is held to it.
const createZoneOf = (
  units: readonly Partial<ClassicListDeviceDataAta>[],
  others: readonly ReturnType<typeof classicAtwDevice>[] = [],
): FacadeContext<ClassicBuildingFacade> => {
  const registry = populatedClassicRegistry({
    buildings: [classicBuildingData()],
    devices: [
      ...units.map((unit, index) =>
        classicAtaDevice({
          Device: classicAtaDeviceData(unit),
          DeviceID: 2000 + index,
        }),
      ),
      ...others,
    ],
  })
  const api = createMockClassicApi({ registry })
  return {
    api,
    facade: new ClassicBuildingFacade(
      api,
      defined(registry.buildings.getById(1)),
    ),
    registry,
  }
}

const HEATING_UNIT: Partial<ClassicListDeviceDataAta> = {
  OperationMode: ClassicOperationMode.heat,
}
const COOLING_UNIT: Partial<ClassicListDeviceDataAta> = {
  OperationMode: ClassicOperationMode.cool,
}
const HEATING_RANGE = { max: 31, min: 10 }
const COOLING_RANGE = { max: 31, min: 16 }

// Pairs that are no interval. A zone folds what its units resolve, so
// only a pair EVERY unit is listed with reaches the fold as one value:
// beside a sound unit it merely differs, and reads as no shared range
// whatever the pair is taken for.
const COLLAPSED_UNIT: Partial<ClassicListDeviceDataAta> = {
  ...HEATING_UNIT,
  MaxTempHeat: 0,
  MinTempHeat: 0,
}
const REVERSED_UNIT: Partial<ClassicListDeviceDataAta> = {
  ...HEATING_UNIT,
  MaxTempHeat: 10,
  MinTempHeat: 31,
}

describe('zone setpoint range', () => {
  it.each([
    { create: createBuildingFacade, kind: 'building' },
    { create: createFloorFacade, kind: 'floor' },
    { create: createAreaFacade, kind: 'area' },
  ])(
    'reads the range of a $kind off its units, with no request',
    ({ create }) => {
      const { api, facade } = create()

      expect(facade.getTemperatureRange()).toStrictEqual(HEATING_RANGE)
      expect(calledMembers(api)).toStrictEqual([])
    },
  )

  const namedModes: readonly {
    readonly mode: Parameters<ClassicBuildingFacade['getTemperatureRange']>[0]
    readonly spelling: string
  }[] = [
    { mode: ClassicOperationMode.cool, spelling: 'Classic-numbered' },
    { mode: 'Cool', spelling: 'Home-named' },
  ]

  it.each(namedModes)(
    'answers the range of a $spelling mode, whatever mode its units are in',
    ({ mode }) => {
      const { facade } = createZoneOf([HEATING_UNIT, COOLING_UNIT])

      expect(facade.getTemperatureRange(mode)).toStrictEqual(COOLING_RANGE)
    },
  )

  // The fold is on the ranges, never on the modes: units in three modes
  // that advertise one interval share it.
  it('answers the range units in different modes share', () => {
    const { facade } = createZoneOf([
      COOLING_UNIT,
      { OperationMode: ClassicOperationMode.dry },
      { OperationMode: ClassicOperationMode.auto },
    ])

    expect(facade.getTemperatureRange()).toStrictEqual(COOLING_RANGE)
  })

  // One setpoint goes to every unit of the zone: a range speaks for it
  // only if it is every unit's.
  const unsharedZones: readonly {
    readonly units: readonly Partial<ClassicListDeviceDataAta>[]
    readonly why: string
  }[] = [
    {
      units: [HEATING_UNIT, COOLING_UNIT],
      why: 'units in modes of different ranges',
    },
    {
      units: [HEATING_UNIT, { ...HEATING_UNIT, MinTempHeat: 12 }],
      why: 'units of different lower ends',
    },
    {
      units: [HEATING_UNIT, { ...HEATING_UNIT, MaxTempHeat: 28 }],
      why: 'units of different upper ends',
    },
    {
      units: [COLLAPSED_UNIT, COLLAPSED_UNIT],
      why: 'units all listed with bounds that leave no value between them',
    },
    {
      units: [REVERSED_UNIT, REVERSED_UNIT],
      why: 'units all listed with bounds the wrong way round',
    },
    {
      // The deliberate type breach: an out-of-vocabulary mode is exactly
      // what the compiled types refuse.
      units: [HEATING_UNIT, cast({ OperationMode: 99 })],
      why: 'a unit in a mode outside the vocabulary',
    },
    { units: [], why: 'no air-to-air unit' },
  ]

  it.each(unsharedZones)('answers no range over $why', ({ units }) => {
    expect(createZoneOf(units).facade.getTemperatureRange()).toBeNull()
  })

  it('reads its air-to-air units alone', () => {
    const others = [classicAtwDevice(), classicErvDevice()]

    expect(
      createZoneOf([HEATING_UNIT], others).facade.getTemperatureRange(),
    ).toStrictEqual(HEATING_RANGE)
    expect(createZoneOf([], others).facade.getTemperatureRange()).toBeNull()
  })
})

// The group endpoint hands ONE setpoint to every unit of the zone, and a
// unit keeps the one it held over a value outside its bounds: the write
// is held to the range the units share, on the wire and in the models.
describe('zone group write, held to the range its units share', () => {
  const heldWrites: readonly {
    readonly sent: ClassicGroupState
    readonly state: ClassicGroupState
    readonly units: readonly Partial<ClassicListDeviceDataAta>[]
    readonly why: string
  }[] = [
    {
      sent: { SetTemperature: 10 },
      state: { SetTemperature: 5 },
      units: [HEATING_UNIT, HEATING_UNIT],
      why: 'under the range of the mode its units are in',
    },
    {
      sent: { SetTemperature: 31 },
      state: { SetTemperature: 40 },
      units: [HEATING_UNIT, HEATING_UNIT],
      why: 'over the range of the mode its units are in',
    },
    {
      sent: { OperationMode: ClassicOperationMode.cool, SetTemperature: 16 },
      state: { OperationMode: ClassicOperationMode.cool, SetTemperature: 12 },
      units: [HEATING_UNIT, COOLING_UNIT],
      why: 'under the range of the mode the state names',
    },
    {
      // A `null` mode is the group's "leave as it is": it names none.
      sent: { OperationMode: null, SetTemperature: 16 },
      state: { OperationMode: null, SetTemperature: 12.2 },
      units: [COOLING_UNIT, COOLING_UNIT],
      why: 'beside a mode left as it is',
    },
  ]

  it.each(heldWrites)(
    'brings back a setpoint $why',
    async ({ sent, state, units }) => {
      const { api, facade, registry } = createZoneOf(units)
      await facade.updateGroupState(state)

      expect(sentGroupState(api)).toStrictEqual(sent)
      expect(ataSetpoints(registry)).toStrictEqual(
        units.map(() => sent.SetTemperature),
      )
    },
  )

  // No one value is every unit's nearest there. And a pair that is no
  // interval must never reach the clamp: bounds the wrong way round,
  // shared by every unit, would send the upper one whatever was asked.
  // An end that is missing cannot get that far, the fold reading it as
  // no range, the unit beside it sound or not.
  const unheldZones: readonly {
    readonly units: readonly Partial<ClassicListDeviceDataAta>[]
    readonly why: string
  }[] = [
    { units: [HEATING_UNIT, COOLING_UNIT], why: 'units of different ranges' },
    {
      units: [REVERSED_UNIT, REVERSED_UNIT],
      why: 'units all listed with bounds the wrong way round',
    },
    {
      units: [HEATING_UNIT, cast({ ...HEATING_UNIT, MinTempHeat: undefined })],
      why: 'a unit listed without a bound, beside one that resolves a range',
    },
  ]

  it.each(unheldZones)(
    'sends the setpoint as asked, on its half degree, over $why',
    async ({ units }) => {
      const { api, facade, registry } = createZoneOf(units)
      await facade.updateGroupState({ SetTemperature: 5.4 })

      expect(sentGroupState(api)).toStrictEqual({ SetTemperature: 5.5 })
      expect(ataSetpoints(registry)).toStrictEqual([5.5, 5.5])
    },
  )

  // The range holds the setpoint a write NAMES. A mode named alone
  // moves no setpoint: each unit keeps the one it holds, in its own
  // time, as MELCloud does for a mode changed on the unit.
  it('holds nothing in a write that names a mode and no setpoint', async () => {
    const { api, facade, registry } = createZoneOf([
      { ...HEATING_UNIT, SetTemperature: 12 },
    ])
    await facade.updateGroupState({ OperationMode: ClassicOperationMode.cool })

    expect(sentGroupState(api)).toStrictEqual({
      OperationMode: ClassicOperationMode.cool,
    })
    expect(ataSetpoints(registry)).toStrictEqual([12])
  })
})

describe('floor facade', () => {
  it('returns floor devices', () => {
    const { facade } = createFloorFacade()

    expect(facade.devices).toHaveLength(2)
  })

  it('has correct properties', () => {
    const { facade } = createFloorFacade()

    expect(facade.id).toBe(10)
    expect(facade.name).toBe('ClassicFloor')
  })
})

describe('area facade', () => {
  it('returns area devices', () => {
    const { facade } = createAreaFacade()

    expect(facade.devices).toHaveLength(3)
  })

  it('has correct properties', () => {
    const { facade } = createAreaFacade()

    expect(facade.id).toBe(100)
    expect(facade.name).toBe('ClassicArea')
  })
})

describe('base facade frost protection fallback', () => {
  it('falls back to device frost protection when zone fails', async () => {
    const fpMock = vi
      .fn<ClassicAPIAdapter['getFrostProtection']>()
      .mockResolvedValueOnce(
        err({ cause: new Error('zone not found'), kind: 'network' as const }),
      )
      .mockResolvedValue(
        ok(classicFrostProtectionResponse({ FPDefined: true })),
      )
    const { facade } = createAreaFacade({ getFrostProtection: fpMock })
    const value = okValue(await facade.getFrostProtection())

    expect(value).toHaveProperty('isEnabled')
    expect(fpMock).toHaveBeenCalledTimes(2)
  })

  it('uses cached frost protection state on subsequent calls', async () => {
    const fpMock = vi
      .fn<ClassicAPIAdapter['getFrostProtection']>()
      .mockResolvedValue(
        ok(classicFrostProtectionResponse({ FPDefined: true })),
      )
    const { facade } = createAreaFacade({ getFrostProtection: fpMock })
    const result1 = await facade.getFrostProtection()
    const result2 = await facade.getFrostProtection()

    expect(result2).toStrictEqual(result1)
    expect(fpMock).toHaveBeenCalledTimes(2)
  })

  it('uses cached device-level frost protection on subsequent calls', async () => {
    const fpMock = vi
      .fn<ClassicAPIAdapter['getFrostProtection']>()
      .mockResolvedValueOnce(
        err({ cause: new Error('zone not found'), kind: 'network' as const }),
      )
      .mockResolvedValue(ok(classicFrostProtectionResponse()))
    const { facade } = createAreaFacade({ getFrostProtection: fpMock })
    const result1 = await facade.getFrostProtection()
    const result2 = await facade.getFrostProtection()

    expect(result2).toStrictEqual(result1)
    expect(fpMock).toHaveBeenCalledTimes(3)
  })
})

describe('base facade holiday mode fallback', () => {
  it('falls back to device holiday mode when zone fails', async () => {
    const hmMock = vi
      .fn<ClassicAPIAdapter['getHolidayMode']>()
      .mockResolvedValueOnce(
        err({ cause: new Error('zone not found'), kind: 'network' as const }),
      )
      .mockResolvedValue(ok(classicHolidayModeResponse({ HMDefined: true })))
    const { facade } = createAreaFacade({ getHolidayMode: hmMock })
    const value = okValue(await facade.getHolidayMode())

    expect(value).toHaveProperty('isEnabled')
    expect(hmMock).toHaveBeenCalledTimes(2)
  })

  it('uses cached zone-level holiday mode on subsequent calls', async () => {
    const hmMock = vi
      .fn<ClassicAPIAdapter['getHolidayMode']>()
      .mockResolvedValue(ok(classicHolidayModeResponse({ HMDefined: true })))
    const { facade } = createAreaFacade({ getHolidayMode: hmMock })
    const result1 = await facade.getHolidayMode()
    const result2 = await facade.getHolidayMode()

    expect(result2).toStrictEqual(result1)
    expect(hmMock).toHaveBeenCalledTimes(2)
  })

  it('uses cached device-level holiday mode on subsequent calls', async () => {
    const hmMock = vi
      .fn<ClassicAPIAdapter['getHolidayMode']>()
      .mockResolvedValueOnce(
        err({ cause: new Error('zone not found'), kind: 'network' as const }),
      )
      .mockResolvedValue(ok(classicHolidayModeResponse()))
    const { facade } = createAreaFacade({ getHolidayMode: hmMock })
    const result1 = await facade.getHolidayMode()
    const result2 = await facade.getHolidayMode()

    expect(result2).toStrictEqual(result1)
    expect(hmMock).toHaveBeenCalledTimes(3)
  })
})

describe('base facade frost protection with device fallback', () => {
  it('uses DeviceIds location when frost protection is not defined', async () => {
    const fpMock = vi
      .fn<ClassicAPIAdapter['getFrostProtection']>()
      .mockResolvedValueOnce(
        err({ cause: new Error('zone not found'), kind: 'network' as const }),
      )
      .mockResolvedValue(ok(classicFrostProtectionResponse()))
    const { api, facade } = createAreaFacade({ getFrostProtection: fpMock })
    await facade.updateFrostProtection({ isEnabled: true, max: 14, min: 6 })
    const call = vi.mocked(api.updateFrostProtection).mock.lastCall?.[0]

    expect(call).toBeDefined()

    expect(defined(call).postData).toHaveProperty('DeviceIds')
  })

  it('rethrows the original cause when location fetch fails', async () => {
    const cause = new Error('upstream-fail')
    const fpMock = vi
      .fn<ClassicAPIAdapter['getFrostProtection']>()
      .mockResolvedValue(err({ cause, kind: 'network' as const }))
    const { facade } = createAreaFacade({ getFrostProtection: fpMock })

    await expect(
      facade.updateFrostProtection({ isEnabled: true, max: 14, min: 6 }),
    ).rejects.toBe(cause)
  })

  it('throws a synthesised Error when location failure has no Error cause', async () => {
    const fpMock = vi
      .fn<ClassicAPIAdapter['getFrostProtection']>()
      .mockResolvedValue(err({ kind: 'rate-limited', retryAfterMs: 60_000 }))
    const { facade } = createAreaFacade({ getFrostProtection: fpMock })

    await expect(
      facade.updateFrostProtection({ isEnabled: true, max: 14, min: 6 }),
    ).rejects.toThrow('Could not resolve location: rate-limited')
  })
})

describe('base facade holiday mode with device fallback', () => {
  it('uses Devices location when holiday mode is not defined', async () => {
    const hmMock = vi
      .fn<ClassicAPIAdapter['getHolidayMode']>()
      .mockResolvedValueOnce(
        err({ cause: new Error('zone not found'), kind: 'network' as const }),
      )
      .mockResolvedValue(ok(classicHolidayModeResponse()))
    const { api, facade } = createAreaFacade({ getHolidayMode: hmMock })
    await facade.updateHolidayMode({
      endDate: '2024-12-31',
      isEnabled: true,
      startDate: '2024-01-01',
    })
    const call = vi.mocked(api.updateHolidayMode).mock.lastCall?.[0]

    expect(call).toBeDefined()

    expect(defined(call).postData.HMTimeZones[0]).toHaveProperty('Devices')
  })

  it('rethrows the original cause when holiday mode location fetch fails', async () => {
    const cause = new Error('upstream-fail')
    const hmMock = vi
      .fn<ClassicAPIAdapter['getHolidayMode']>()
      .mockResolvedValue(err({ cause, kind: 'network' as const }))
    const { facade } = createAreaFacade({ getHolidayMode: hmMock })

    await expect(
      facade.updateHolidayMode({
        endDate: '2024-12-31',
        isEnabled: true,
        startDate: '2024-01-01',
      }),
    ).rejects.toBe(cause)
  })
})

describe('base device facade type mismatch', () => {
  it('throws when device type does not match facade type', () => {
    const registry = createRegistry()
    const api = createMockClassicApi({ registry })
    const instance = defined(registry.devices.getById(1001))
    assertClassicDeviceType(instance, ClassicDeviceType.Atw)
    const facade = new ClassicDeviceAtaFacade(api, cast(instance))

    expect(() => facade.data).toThrow('ClassicDevice type mismatch')
  })
})

describe('base facade instance error', () => {
  it('throws when instance not found in registry', () => {
    const { facade, registry } = createAreaFacade()
    registry.syncAreas([])

    expect(() => facade.name).toThrow('not found')
  })

  it('throws EntityNotFoundError after the entity is evicted from the registry', () => {
    const { facade, registry } = createAreaFacade()
    registry.syncAreas([])

    expect(() => facade.name).toThrow(EntityNotFoundError)
    expect(() => facade.name).toThrow('Area with id 100 not found')
  })

  it('exists returns true before eviction and false afterwards', () => {
    const { facade, registry } = createAreaFacade()

    expect(facade.exists).toBe(true)

    registry.syncAreas([])

    expect(facade.exists).toBe(false)
  })

  it('throws when no device id for device-level frost protection fallback', async () => {
    const fpMock = vi
      .fn<ClassicAPIAdapter['getFrostProtection']>()
      .mockResolvedValueOnce(
        err({ cause: new Error('zone not found'), kind: 'network' as const }),
      )
    const registry = createRegistry()
    const api = createMockClassicApi({ getFrostProtection: fpMock, registry })
    registry.syncAreas([
      classicBuildingAreaData({ ID: 200, Name: 'Empty ClassicArea' }),
    ])
    const instance = defined(registry.areas.getById(200))
    const facade = new ClassicAreaFacade(api, instance)

    await expect(facade.getFrostProtection()).rejects.toThrow(
      'No device found for',
    )
  })
})

describe('ata device facade', () => {
  it('returns device data', () => {
    const { facade } = createAtaFacade()

    expect(facade.data.Power).toBe(true)
    expect(facade.type).toBe(ClassicDeviceType.Ata)
  })

  it('exposes the semantic power and rssi getters', () => {
    const { facade } = createAtaFacade()

    expect(facade.power).toBe(true)
    expect(facade.rssi).toBe(-50)
  })

  it('returns self as devices array', () => {
    const { facade } = createAtaFacade()

    expect(facade.devices).toHaveLength(1)
    expect(defined(facade.devices[0]).id).toBe(1000)
  })

  it('fetches device data', async () => {
    const { api, facade } = createAtaFacade()
    const data = await facade.fetch()

    expect(data.Power).toBe(true)
    expect(api.fetch).toHaveBeenCalledWith()
  })

  it('calls getValues', async () => {
    const { api, facade } = createAtaFacade()
    await facade.getValues()

    expect(api.getValues).toHaveBeenCalledWith(expect.any(Object))
    // The read updated the model: the device's own sync is announced.
    expect(api.notifySync).toHaveBeenCalledExactlyOnceWith({
      ids: [1000],
      type: undefined,
    })
  })

  it('calls energy', async () => {
    const { api, facade } = createAtaFacade()
    await facade.getEnergy()

    expect(api.getEnergy).toHaveBeenCalledWith(expect.any(Object))
  })

  it('calls energy with query', async () => {
    const { api, facade } = createAtaFacade()
    await facade.getEnergy({ from: '2024-01-01', to: '2024-01-31' })

    expect(api.getEnergy).toHaveBeenCalledWith(expect.any(Object))
  })

  it('builds the ATA energy report with per-mode series in kWh', async () => {
    const { api, facade } = createAtaFacade({
      getEnergy: vi
        .fn<ClassicAPIAdapter['getEnergy']>()
        .mockResolvedValue(
          ok(
            mock<ClassicEnergyDataAta>({
              Auto: [0, 0],
              Cooling: [0.5, 1],
              Dry: [0, 0],
              Fan: [0, 0],
              Heating: [0, 0],
              Labels: [0, 1],
              LabelType: 4,
              Other: [0, 0],
              TotalAutoConsumed: 0,
              TotalCoolingConsumed: 1.5,
              TotalDryConsumed: 0,
              TotalFanConsumed: 0,
              TotalHeatingConsumed: 0,
              TotalOtherConsumed: 0,
              UsageDisclaimerPercentages: '100',
            }),
          ),
        ),
      locale: 'en-US',
    })

    const value = okValue(
      await facade.getEnergyReport({ from: '2024-01-07', to: '2024-01-08' }),
    )

    expect(api.getEnergy).toHaveBeenCalledWith(expect.any(Object))
    expect(value.unit).toBe('kWh')
    expect(value.series.map(({ name }) => name)).toStrictEqual([
      'Heating',
      'Cooling',
      'Auto',
      'Dry',
      'Fan',
      'Other',
    ])
    expect(value.series[1]?.data).toStrictEqual([0.5, 1])
    // .NET day-of-week 0 (Sunday) remaps to ISO 7 before formatting.
    expect(value.labels[0]).toBe('Sun')
    expect(value.labels[1]).toBe('Mon')
  })

  it('rebuilds multi-day energy labels as dates', async () => {
    const { facade } = createAtaFacade({
      getEnergy: vi
        .fn<ClassicAPIAdapter['getEnergy']>()
        .mockResolvedValue(
          ok(
            mock<ClassicEnergyDataAta>({
              Auto: [0, 0, 0, 0, 0, 0, 0],
              Cooling: [1, 1, 1, 1, 1, 1, 1],
              Dry: [0, 0, 0, 0, 0, 0, 0],
              Fan: [0, 0, 0, 0, 0, 0, 0],
              Heating: [0, 0, 0, 0, 0, 0, 0],
              Labels: [1, 2, 3, 4, 5, 6, 0],
              LabelType: 4,
              Other: [0, 0, 0, 0, 0, 0, 0],
              TotalAutoConsumed: 0,
              TotalCoolingConsumed: 7,
              TotalDryConsumed: 0,
              TotalFanConsumed: 0,
              TotalHeatingConsumed: 0,
              TotalOtherConsumed: 0,
              UsageDisclaimerPercentages: '100',
            }),
          ),
        ),
      locale: 'fr-FR',
    })

    const { labels } = okValue(
      await facade.getEnergyReport({ from: '2024-01-08', to: '2024-01-15' }),
    )

    // Seven weekday buckets over seven calendar days rebuild as dates —
    // and must never reach the day-of-week formatter again (42.0.1
    // crashed re-parsing the rebuilt strings as day numbers).
    expect(labels).toStrictEqual([
      '8 janv.',
      '9 janv.',
      '10 janv.',
      '11 janv.',
      '12 janv.',
      '13 janv.',
      '14 janv.',
    ])
  })

  it('lowers Z-suffixed report bounds to wall-clock in the display timezone', async () => {
    const getEnergy = vi
      .fn<ClassicAPIAdapter['getEnergy']>()
      .mockResolvedValue(
        ok(
          mock<ClassicEnergyDataAta>({
            Auto: [0, 0],
            Cooling: [0.5, 1],
            Dry: [0, 0],
            Fan: [0, 0],
            Heating: [0, 0],
            Labels: [0, 1],
            LabelType: 0,
            Other: [0, 0],
            TotalAutoConsumed: 0,
            TotalCoolingConsumed: 1.5,
            TotalDryConsumed: 0,
            TotalFanConsumed: 0,
            TotalHeatingConsumed: 0,
            TotalOtherConsumed: 0,
            UsageDisclaimerPercentages: '100',
          }),
        ),
      )
    const { facade } = createAtaFacade({ getEnergy, timezone: 'Europe/Paris' })

    // `new Date().toISOString()` output must not crash the Temporal
    // Plain parsing — the instants lower to Paris wall-clock instead.
    const result = await facade.getEnergyReport({
      from: '2024-01-07T23:30:00.000Z',
      to: '2024-01-08T23:30:00.000Z',
    })

    expect(result.ok).toBe(true)
    expect(getEnergy).toHaveBeenCalledWith({
      postData: matchObject({
        FromDate: '2024-01-08T00:30:00',
        ToDate: '2024-01-09T00:30:00',
      }),
    })
  })

  it('formats a one-day energy report with clock labels', async () => {
    const { facade } = createAtaFacade({
      getEnergy: vi
        .fn<ClassicAPIAdapter['getEnergy']>()
        .mockResolvedValue(
          ok(
            mock<ClassicEnergyDataAta>({
              Auto: [0, 0],
              Cooling: [0.2, 0.3],
              Dry: [0, 0],
              Fan: [0, 0],
              Heating: [0, 0],
              Labels: [9, 10],
              LabelType: 0,
              Other: [0, 0],
              TotalAutoConsumed: 0,
              TotalCoolingConsumed: 0.5,
              TotalDryConsumed: 0,
              TotalFanConsumed: 0,
              TotalHeatingConsumed: 0,
              TotalOtherConsumed: 0,
              UsageDisclaimerPercentages: '100',
            }),
          ),
        ),
      locale: 'fr-FR',
    })

    const { labels } = okValue(
      await facade.getEnergyReport({ from: '2024-01-07', to: '2024-01-08' }),
    )

    // The one-day report's bare hour numbers render as clock labels.
    expect(labels).toStrictEqual(['09:00', '10:00'])
  })

  it('calls operationModes', async () => {
    const { facade } = createAtaFacade()
    const value = okValue(await facade.getOperationModes())

    expect(value).toHaveProperty('labels')
    expect(value).toHaveProperty('series')
  })

  it('calls temperatures', async () => {
    const { api, facade } = createAtaFacade()
    const value = okValue(await facade.getTemperatures())

    expect(value).toHaveProperty('series')
    expect(api.getTemperatures).toHaveBeenCalledWith(expect.any(Object))
  })

  it('calls internalTemperatures on the type that has them', async () => {
    const { api, facade } = createAtwFacade()
    const value = okValue(await facade.getInternalTemperatures())

    expect(value).toHaveProperty('series')
    expect(api.getInternalTemperatures).toHaveBeenCalledWith(expect.any(Object))
  })

  // The docs say ATW only, and they now mean it: the wire call used to
  // fire anyway and every series was masked away after.
  it('answers internalTemperatures without the wire on a type without them', async () => {
    const { api, facade } = createAtaFacade()
    const value = okValue(await facade.getInternalTemperatures())

    expect(value.series).toStrictEqual([])
    expect(value.labels).toStrictEqual([])
    expect(api.getInternalTemperatures).not.toHaveBeenCalled()
  })

  // The legends are positional wire contracts, and the two ATW variants
  // deliberately diverge on the tank pair (Set-then-actual on
  // single-zone, actual-then-Set on dual-zone) — inherited wire order,
  // codified here so a well-meant "fix" fails instead of shipping.
  it('pins the single-zone internal legend order', async () => {
    const { facade } = createAtwFacade({
      getInternalTemperatures: vi
        .fn<ClassicAPIAdapter['getInternalTemperatures']>()
        .mockResolvedValue(
          ok(classicReportData({ Data: [[1], [2], [3], [4], [5], [6], [7]] })),
        ),
    })
    const value = okValue(await facade.getInternalTemperatures())

    expect(value.series.map(({ name }) => name)).toStrictEqual([
      'FlowTemperature',
      'FlowTemperatureBoiler',
      'ReturnTemperature',
      'ReturnTemperatureBoiler',
      'SetTankWaterTemperature',
      'TankWaterTemperature',
      'MixingTankWaterTemperature',
    ])
  })

  it('pins the dual-zone internal legend order', async () => {
    const { facade } = createZone2Facade(
      {},
      {
        getInternalTemperatures: vi
          .fn<ClassicAPIAdapter['getInternalTemperatures']>()
          .mockResolvedValue(
            ok(
              classicReportData({
                Data: [[1], [2], [3], [4], [5], [6], [7], [8], [9], [10], [11]],
              }),
            ),
          ),
      },
    )
    const value = okValue(await facade.getInternalTemperatures())

    expect(value.series.map(({ name }) => name)).toStrictEqual([
      'FlowTemperature',
      'FlowTemperatureBoiler',
      'FlowTemperatureZone1',
      'FlowTemperatureZone2',
      'ReturnTemperature',
      'ReturnTemperatureBoiler',
      'ReturnTemperatureZone1',
      'ReturnTemperatureZone2',
      'SetTankWaterTemperature',
      'TankWaterTemperature',
      'MixingTankWaterTemperature',
    ])
  })

  it('calls hourlyTemperatures on the type that has them', async () => {
    const { api, facade } = createAtwFacade()
    const value = okValue(await facade.getHourlyTemperatures(12))

    expect(value).toHaveProperty('series')
    expect(api.getHourlyTemperatures).toHaveBeenCalledWith(expect.any(Object))
  })

  it('answers hourlyTemperatures without the wire on a type without them', async () => {
    const { api, facade } = createAtaFacade()
    const value = okValue(await facade.getHourlyTemperatures(12))

    expect(value.series).toStrictEqual([])
    expect(api.getHourlyTemperatures).not.toHaveBeenCalled()
  })

  it('formats the hourly temperature labels as clock labels', async () => {
    const { facade } = createAtwFacade({
      getHourlyTemperatures: vi
        .fn<ClassicAPIAdapter['getHourlyTemperatures']>()
        .mockResolvedValue(ok(classicReportData({ Labels: ['5'] }))),
      locale: 'fr-FR',
    })

    const { labels } = okValue(await facade.getHourlyTemperatures(9))

    expect(labels).toStrictEqual(['09:05'])
  })

  it('covers the whole of today hour by hour when no hour is given', async () => {
    vi.spyOn(Temporal.Now, 'plainTimeISO').mockReturnValue(
      new Temporal.PlainTime(1),
    )
    try {
      // Pin the label locale: the runner's default is not ours.
      const { api, facade } = createAtwFacade({ locale: 'fr-FR' })
      const value = okValue(await facade.getHourlyTemperatures())

      expect(api.getHourlyTemperatures).toHaveBeenCalledTimes(2)
      expect(
        vi
          .mocked(api.getHourlyTemperatures)
          .mock.calls.map(([{ postData }]) => postData.hour),
      ).toStrictEqual([0, 1])
      // Two one-label hours concatenate, then hours 2-23 pad blank
      // minutes so the axis spans the whole day.
      expect(value.labels).toHaveLength(2 + 22 * 60)
      expect(value.labels[2]).toBe('02:00')
      expect(value.labels.at(-1)).toBe('23:59')
    } finally {
      vi.mocked(Temporal.Now.plainTimeISO).mockRestore()
    }
  })

  it('calls getTiles without selection', async () => {
    const { facade } = createAtaFacade()
    const value = okValue(await facade.getTiles())

    expect(value).toHaveProperty('Tiles')
  })

  it('calls getTiles with true selection', async () => {
    const { facade } = createAtaFacade()
    const value = okValue(await facade.getTiles(true))

    expect(value).toHaveProperty('Tiles')
  })

  it('updateValues calls api.updateValues', async () => {
    const { api, facade } = createAtaFacade()
    await facade.updateValues({ Power: false })

    expect(api.updateValues).toHaveBeenCalledWith(expect.any(Object))
    // A write that lands reads nothing first: 56.0.0's pre-write
    // `/Device/Get` was reverted in 57.0.0 and must not come back
    // unnoticed.
    expect(api.getValues).not.toHaveBeenCalled()
  })

  // A read that failed changed nothing, so it announces nothing: the
  // registry cycle holds the same rule (a failed refresh never announces
  // a completed sync), and a host re-reads every device on the signal.
  it('getValues propagates failure without touching the device model', async () => {
    const { api, facade } = createAtaFacade({
      getValues: vi
        .fn<ClassicAPIAdapter['getValues']>()
        .mockResolvedValue(
          err({ cause: new Error('boom'), kind: 'network' as const }),
        ),
    })
    const result = await facade.getValues()

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error.kind).toBe('network')
    expect(api.notifySync).not.toHaveBeenCalled()
  })

  it('updateValues throws when no data differs', async () => {
    const { api, facade } = createAtaFacade()

    await expect(
      facade.updateValues({
        OperationMode: ClassicOperationMode.heat,
        Power: true,
        SetTemperature: 24,
      }),
    ).rejects.toThrow(new NoChangesError(1000))

    // The refusal itself costs no wire call, read or write.
    expect(api.getValues).not.toHaveBeenCalled()
  })

  it('updateValues raises no flag for an undefined-valued key', async () => {
    const { api, facade } = createAtaFacade()
    await facade.updateValues(cast({ Power: false, SetTemperature: undefined }))
    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]

    expect(call).toBeDefined()

    expect(
      mock<ClassicSetDevicePostData<typeof ClassicDeviceType.Ata>>(
        defined(call).postData,
      ).EffectiveFlags,
    ).toBe(1)
  })

  it('clamps target temperature to operation mode range', async () => {
    const { api, facade } = createAtaFacade()
    await facade.updateValues({ SetTemperature: 0 })
    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]

    expect(call).toBeDefined()

    expect(
      mock<ClassicSetDevicePostData<typeof ClassicDeviceType.Ata>>(
        defined(call).postData,
      ).SetTemperature,
    ).toBeGreaterThanOrEqual(10)
  })

  it('reads the per-mode range from the device bounds', () => {
    const { facade } = createAtaFacade()

    expect(facade.getTemperatureRange(ClassicOperationMode.heat)).toStrictEqual(
      { max: 31, min: 10 },
    )

    expect(facade.getTemperatureRange(ClassicOperationMode.cool)).toStrictEqual(
      { max: 31, min: 16 },
    )

    // The cross-dialect widening: a Home mode string resolves through
    // the total bijection to the same range as its Classic twin, and an
    // out-of-vocabulary string degrades to no-clamp like a bad number.
    expect(facade.getTemperatureRange('Cool')).toStrictEqual({
      max: 31,
      min: 16,
    })
    expect(facade.getTemperatureRange(cast('Unknown'))).toBeNull()

    expect(facade.getTemperatureRange(cast(99))).toBeNull()
  })
})

describe('ata device facade group', () => {
  it('projects the device state as a group of one', async () => {
    const { facade } = createAtaFacade()
    const state = okValue(await facade.getGroup())

    expect(state.Power).toBe(true)
    expect(state.FanSpeed).toBe(ClassicFanSpeed.moderate)
    expect(state.SetTemperature).toBe(24)
    expect(state.VaneHorizontalDirection).toBe(ClassicHorizontal.auto)
    expect(state.VaneVerticalDirection).toBe(ClassicVertical.auto)
  })

  it('maps a silent fan speed to null (a group cannot hold silent)', async () => {
    const facade = buildAtaFacade({ FanSpeed: ClassicFanSpeed.silent })

    expect(okValue(await facade.getGroup()).FanSpeed).toBeNull()
  })

  it('maps an unset fan speed to null', async () => {
    const facade = buildAtaFacade(cast({ FanSpeed: undefined }))

    expect(okValue(await facade.getGroup()).FanSpeed).toBeNull()
  })

  it('translates the group state to per-device update tags', async () => {
    const { api, facade } = createAtaFacade()
    await facade.updateGroupState({
      FanSpeed: ClassicFanSpeed.moderate,
      OperationMode: ClassicOperationMode.cool,
      Power: true,
      SetTemperature: 20,
      VaneHorizontalDirection: ClassicHorizontal.swing,
      VaneVerticalDirection: ClassicVertical.swing,
    })
    const postData = mock<
      ClassicSetDevicePostData<typeof ClassicDeviceType.Ata>
    >(defined(vi.mocked(api.updateValues).mock.lastCall?.[0]).postData)

    expect(postData.SetFanSpeed).toBe(ClassicFanSpeed.moderate)
    expect(postData.VaneHorizontal).toBe(ClassicHorizontal.swing)
    expect(postData.VaneVertical).toBe(ClassicVertical.swing)
  })

  it('drops null group fields from the device update', async () => {
    const { api, facade } = createAtaFacade()
    // Power flips (the fixture is on) so the write is a real change; the
    // null fields must leave no flag behind, so only Power's flag stands.
    await facade.updateGroupState({
      FanSpeed: null,
      OperationMode: null,
      Power: false,
      SetTemperature: null,
      VaneHorizontalDirection: null,
      VaneVerticalDirection: null,
    })
    const postData = mock<
      ClassicSetDevicePostData<typeof ClassicDeviceType.Ata>
    >(defined(vi.mocked(api.updateValues).mock.lastCall?.[0]).postData)

    expect(postData.Power).toBe(false)
    expect(postData.EffectiveFlags).toBe(1)
  })

  it('resolves an all-null group delta without a wire call', async () => {
    const { api, facade } = createAtaFacade()
    await facade.updateGroupState({ Power: null })

    expect(api.updateValues).not.toHaveBeenCalled()
  })

  it('tolerates a device already matching the group state', async () => {
    const { api, facade } = createAtaFacade()
    // Power already matches the fixture, so the base update raises
    // NoChangesError — a no-op group write must resolve as success.
    await facade.updateGroupState({ Power: true })

    expect(api.updateValues).not.toHaveBeenCalled()
  })

  it('propagates a real group update failure', async () => {
    const { facade } = createAtaFacade({
      updateValues: cast(
        vi
          .fn<ClassicAPIAdapter['updateValues']>()
          .mockRejectedValue(new Error('boom')),
      ),
    })

    await expect(facade.updateGroupState({ Power: false })).rejects.toThrow(
      'boom',
    )
  })
})

describe('atw device facade', () => {
  it('returns device data', () => {
    const { facade } = createAtwFacade()

    expect(facade.type).toBe(ClassicDeviceType.Atw)
  })

  it('builds the ATW energy report with consumed and produced series', async () => {
    // Pin the label locale: the runner's default is not ours.
    const { facade } = createAtwFacade({
      getEnergy: vi
        .fn<ClassicAPIAdapter['getEnergy']>()
        .mockResolvedValue(
          ok(
            mock<ClassicEnergyDataAtw>({
              Cooling: [0, 0],
              CoP: [2.5, null],
              Heating: [5.1, 4.9],
              HotWater: [2.5, 2.6],
              Labels: [12, 13],
              LabelType: 1,
              ProducedCooling: [0, 0],
              ProducedHeating: [15.2, 14.8],
              ProducedHotWater: [6.1, 6.2],
              TotalCoolingConsumed: 0,
              TotalCoolingProduced: 0,
              TotalHeatingConsumed: 10,
              TotalHeatingProduced: 30,
              TotalHotWaterConsumed: 5.1,
              TotalHotWaterProduced: 12.3,
            }),
          ),
        ),
      locale: 'fr-FR',
    })

    const value = okValue(
      await facade.getEnergyReport({ from: '2024-01-12', to: '2024-01-14' }),
    )

    expect(value.unit).toBe('kWh')
    expect(value.series.map(({ name }) => name)).toStrictEqual([
      'Heating',
      'Cooling',
      'HotWater',
      'ProducedHeating',
      'ProducedCooling',
      'ProducedHotWater',
    ])
    expect(value.series[0]?.data).toStrictEqual([5.1, 4.9])
    // `CoP` never charts: a ratio cannot share the kWh axis.
    expect(value.series.map(({ name }) => name)).not.toContain('CoP')
    // Two buckets over two calendar days: the raw day-of-month labels
    // rebuild as localized dates anchored on `from`.
    expect(value.labels).toStrictEqual(['12 janv.', '13 janv.'])
  })

  it('clamps target temperatures', async () => {
    const { api, facade } = createAtwFacade(
      atwSetValuesResponse({
        SetCoolFlowTemperatureZone1: 5,
        SetCoolFlowTemperatureZone2: 5,
        SetHeatFlowTemperatureZone1: 25,
        SetHeatFlowTemperatureZone2: 25,
        SetTankWaterTemperature: 40,
        SetTemperatureZone1: 10,
        SetTemperatureZone2: 10,
      }),
    )
    await facade.updateValues({ SetTemperatureZone1: 0 })
    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]

    expect(call).toBeDefined()

    expect(
      mock<ClassicSetDevicePostData<typeof ClassicDeviceType.Atw>>(
        defined(call).postData,
      ).SetTemperatureZone1,
    ).toBeGreaterThanOrEqual(10)
  })

  it('uses DEFAULT_TEMPERATURE when a temperature key is null', async () => {
    const { api, facade } = createAtwFacade(
      atwSetValuesResponse({
        SetCoolFlowTemperatureZone1: 5,
        SetCoolFlowTemperatureZone2: 5,
        SetHeatFlowTemperatureZone1: 25,
        SetHeatFlowTemperatureZone2: 25,
        SetTankWaterTemperature: 40,
        SetTemperatureZone1: 10,
        SetTemperatureZone2: 10,
      }),
    )
    await facade.updateValues({ SetTemperatureZone1: cast(null) })
    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]

    expect(call).toBeDefined()

    expect(
      mock<ClassicSetDevicePostData<typeof ClassicDeviceType.Atw>>(
        defined(call).postData,
      ).SetTemperatureZone1,
    ).toBe(10)
  })

  it('merges internal temperatures into temperatures', async () => {
    const { facade } = createAtwFacade()
    const value = okValue(await facade.getTemperatures())

    expect(value).toHaveProperty('series')
  })

  it('propagates outer-temperatures failure without calling internal-temperatures', async () => {
    const failingTemperatures = vi
      .fn<ClassicAPIAdapter['getTemperatures']>()
      .mockResolvedValue(
        err({ cause: new Error('boom'), kind: 'network' as const }),
      )
    const internalTemperatures = vi
      .fn<ClassicAPIAdapter['getInternalTemperatures']>()
      .mockResolvedValue(ok(classicReportData()))
    const { facade } = createAtwFacade({
      getInternalTemperatures: internalTemperatures,
      getTemperatures: failingTemperatures,
    })
    const result = await facade.getTemperatures()

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error.kind).toBe('network')
    expect(internalTemperatures).not.toHaveBeenCalled()
  })
})

describe('atw device facade with zone 2', () => {
  it('handles operation mode zone adjustments', async () => {
    const { api, facade } = createZone2Facade(
      {},
      atwSetValuesResponse({
        EffectiveFlags: 0x8,
        OperationModeZone1: ClassicOperationModeZone.flow,
        OperationModeZone2: ClassicOperationModeZone.flow,
      }),
    )
    await facade.updateValues({
      OperationModeZone1: ClassicOperationModeZone.flow,
    })

    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]
    const postData = mock<
      ClassicSetDevicePostData<typeof ClassicDeviceType.Atw>
    >(defined(call).postData)

    expect(postData.OperationModeZone1).toBe(ClassicOperationModeZone.flow)
    expect(postData.OperationModeZone2).toBe(ClassicOperationModeZone.room)
    // The companion zone carries its own bit. Without it the unit
    // applies zone 1 alone and drops the adjustment, leaving the pair
    // in the state the official MELCloud app forbids.
    expect(defined(call).postData.EffectiveFlags).toBe(
      combineFlags([
        classicAtwFlags.OperationModeZone1,
        classicAtwFlags.OperationModeZone2,
      ]),
    )
  })

  it('adjusts secondary zone when primary changes to cool mode', async () => {
    const { api, facade } = createZone2Facade(
      { CanCool: true },
      atwSetValuesResponse({
        EffectiveFlags: 0x8,
        OperationModeZone1: ClassicOperationModeZone.room_cool,
        OperationModeZone2: ClassicOperationModeZone.room_cool,
      }),
    )
    await facade.updateValues({
      OperationModeZone1: ClassicOperationModeZone.room_cool,
    })

    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]
    const postData = mock<
      ClassicSetDevicePostData<typeof ClassicDeviceType.Atw>
    >(defined(call).postData)

    expect(postData.OperationModeZone1).toBe(ClassicOperationModeZone.room_cool)
    expect(postData.OperationModeZone2).toBe(ClassicOperationModeZone.flow_cool)
  })

  it('adjusts secondary zone down from cool when primary is not cool', async () => {
    const { api, facade } = createZone2Facade(
      {
        CanCool: true,
        OperationModeZone1: ClassicOperationModeZone.room_cool,
        OperationModeZone2: ClassicOperationModeZone.room_cool,
      },
      atwSetValuesResponse({
        EffectiveFlags: 0x8,
        OperationModeZone1: ClassicOperationModeZone.room,
        OperationModeZone2: ClassicOperationModeZone.room,
      }),
    )
    await facade.updateValues({
      OperationModeZone1: ClassicOperationModeZone.room,
    })

    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]
    const postData = mock<
      ClassicSetDevicePostData<typeof ClassicDeviceType.Atw>
    >(defined(call).postData)

    expect(postData.OperationModeZone1).toBe(ClassicOperationModeZone.room)
    expect(postData.OperationModeZone2).toBe(ClassicOperationModeZone.flow)
  })

  it('adjusts secondary when both zones change', async () => {
    const { api, facade } = createZone2Facade(
      {},
      atwSetValuesResponse({
        EffectiveFlags: 0x18,
        OperationModeZone1: ClassicOperationModeZone.flow,
        OperationModeZone2: ClassicOperationModeZone.room,
      }),
    )
    await facade.updateValues({
      OperationModeZone2: ClassicOperationModeZone.flow,
    })

    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]
    const postData = mock<
      ClassicSetDevicePostData<typeof ClassicDeviceType.Atw>
    >(defined(call).postData)

    expect(postData.OperationModeZone1).toBe(ClassicOperationModeZone.room)
    expect(postData.OperationModeZone2).toBe(ClassicOperationModeZone.flow)
  })

  it('does not couple the second zone on a single-zone unit', async () => {
    const registry = new ClassicRegistry()
    registry.syncBuildings([classicBuildingData({ HMDefined: true })])
    registry.syncDevices([
      classicAtwDevice({
        Device: classicAtwDeviceData({
          HasZone2: false,
          OperationModeZone1: ClassicOperationModeZone.flow,
        }),
      }),
    ])
    const api = createMockClassicApi({
      ...atwSetValuesResponse({
        EffectiveFlags: 0x8,
        OperationModeZone1: ClassicOperationModeZone.room,
      }),
      registry,
    })
    const facade = new ClassicDeviceAtwFacade(
      api,
      defined(registry.devices.getById(1001)),
    )
    await facade.updateValues({
      OperationModeZone1: ClassicOperationModeZone.room,
    })

    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]
    const postData = mock<
      ClassicSetDevicePostData<typeof ClassicDeviceType.Atw>
    >(defined(call).postData)

    // The base merge carries the CURRENT zone-2 mode through; a
    // regression of the HasZone2 gate would couple room -> flow here.
    expect(postData.OperationModeZone2).toBe(ClassicOperationModeZone.room)
  })

  it('throws on invalid secondary operation mode zone value', async () => {
    const { facade } = createZone2Facade({
      CanCool: true,
      OperationModeZone2: ClassicOperationModeZone.flow_cool,
    })

    await expect(
      facade.updateValues({
        OperationModeZone1: ClassicOperationModeZone.room_cool,
      }),
    ).rejects.toThrow('Invalid ClassicOperationModeZone')
  })
})

describe('device facade availability', () => {
  it('errs on the available side for an unparsable timestamp', () => {
    const facade = buildAtaFacade({ LastTimeStamp: 'garbage' })

    expect(facade.isAvailable).toBe(true)
  })

  it('errs on the available side for a future-skewed timestamp', () => {
    const facade = buildAtaFacade({
      LastTimeStamp: Temporal.Now.plainDateTimeISO('UTC')
        .add({ hours: 13 })
        .toString(),
    })

    expect(facade.isAvailable).toBe(true)
  })
})

describe('device type guards', () => {
  it.each([
    {
      guard: isClassicAtaFacade,
      match: createAtaFacade,
      name: 'isClassicAtaFacade',
      noMatch: createAtwFacade,
    },
    {
      guard: isClassicAtwFacade,
      match: createAtwFacade,
      name: 'isClassicAtwFacade',
      noMatch: createAtaFacade,
    },
    {
      guard: isClassicErvFacade,
      match: createErvFacade,
      name: 'isClassicErvFacade',
      noMatch: createAtaFacade,
    },
  ])(
    '$name returns true for matching facade and false otherwise',
    ({ guard, match, noMatch }) => {
      // Widen through destructuring so the guard's predicate is not
      // trivially inferred at the call site (preserves the runtime check).
      const {
        facade: matching,
      }: { facade: ClassicDeviceFacade<ClassicDeviceType> } = match()
      const {
        facade: nonMatching,
      }: { facade: ClassicDeviceFacade<ClassicDeviceType> } = noMatch()

      expect(guard(matching)).toBe(true)
      expect(guard(nonMatching)).toBe(false)
    },
  )
})

describe('base device facade tiles', () => {
  it('calls super.getTiles when passed a different device instance', async () => {
    const { facade, registry } = createAtaFacade()
    const otherDevice = defined(registry.devices.getById(1001))
    assertClassicDeviceType(otherDevice, ClassicDeviceType.Atw)
    const value = okValue(
      await facade.getTiles(
        mock<ClassicDevice<typeof ClassicDeviceType.Ata>>(cast(otherDevice)),
      ),
    )

    expect(value).toHaveProperty('Tiles')
  })
})

describe('atw zone 2 facade secondary curve to cool', () => {
  it('converts curve to room_cool when primary is cool', async () => {
    const { api, facade } = createZone2Facade(
      {
        CanCool: true,
        OperationModeZone1: ClassicOperationModeZone.room,
        OperationModeZone2: ClassicOperationModeZone.curve,
      },
      atwSetValuesResponse({
        EffectiveFlags: 0x8,
        OperationModeZone1: ClassicOperationModeZone.room_cool,
        OperationModeZone2: ClassicOperationModeZone.room_cool,
      }),
    )
    await facade.updateValues({
      OperationModeZone1: ClassicOperationModeZone.room_cool,
    })

    expect(api.updateValues).toHaveBeenCalledWith(expect.any(Object))
  })
})

describe('atw zone 2 facade no operation mode change', () => {
  it('returns null when neither zone changes', async () => {
    const { api, facade } = createZone2Facade(
      {},
      atwSetValuesResponse({
        OperationModeZone1: ClassicOperationModeZone.room,
        OperationModeZone2: ClassicOperationModeZone.room,
        Power: false,
      }),
    )
    await facade.updateValues({ Power: false })

    expect(api.updateValues).toHaveBeenCalledWith(expect.any(Object))
  })
})

describe('atw zone 2 facade CanCool false', () => {
  it('skips cool adjustment when CanCool is false', async () => {
    const { api, facade } = createZone2Facade(
      {
        CanCool: false,
        OperationModeZone1: ClassicOperationModeZone.room,
        OperationModeZone2: ClassicOperationModeZone.flow,
      },
      atwSetValuesResponse({
        EffectiveFlags: 0x8,
        OperationModeZone1: ClassicOperationModeZone.flow,
        OperationModeZone2: ClassicOperationModeZone.flow,
      }),
    )
    await facade.updateValues({
      OperationModeZone1: ClassicOperationModeZone.flow,
    })

    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]

    expect(call).toBeDefined()

    const postData = mock<
      ClassicSetDevicePostData<typeof ClassicDeviceType.Atw>
    >(defined(call).postData)

    expect(postData.OperationModeZone2).toBe(ClassicOperationModeZone.flow)
  })
})

describe('erv device facade', () => {
  it('returns device data', () => {
    const { facade } = createErvFacade()

    expect(facade.type).toBe(ClassicDeviceType.Erv)
  })

  // ERV derives nothing: the change set the caller named is the change
  // set that is flagged and posted, unlike ATA's clamp and ATW's zone
  // coupling.
  it('flags and posts the change set as asked', async () => {
    const { api, facade } = createErvFacade()

    await facade.updateValues({ Power: false })
    const call = vi.mocked(api.updateValues).mock.lastCall?.[0]
    const { postData } = defined(call)

    expect(postData.EffectiveFlags).toBe(classicErvFlags.Power)
    expect(postData.Power).toBe(false)
  })

  it('resolves an empty energy report without a wire call', async () => {
    const { api, facade } = createErvFacade()

    const value = okValue(
      await facade.getEnergyReport({ from: '2024-01-01', to: '2024-01-02' }),
    )

    expect(api.getEnergy).not.toHaveBeenCalled()
    expect(value).toStrictEqual({
      from: '2024-01-01',
      labels: [],
      series: [],
      to: '2024-01-02',
      unit: 'kWh',
    })
  })

  it('filters operation modes for ERV-specific labels', async () => {
    const { facade } = createErvFacade({
      getOperationModes: vi
        .fn<ClassicAPIAdapter['getOperationModes']>()
        .mockResolvedValue(
          ok([
            { Key: 'Power', Value: 50 },
            { Key: 'ActualRecovery', Value: 30 },
            { Key: 'ActualBypassOperationMode', Value: 10 },
            { Key: 'Heating', Value: 10 },
          ]),
        ),
    })
    const { labels } = okValue(await facade.getOperationModes())

    expect(labels).toContain('Power')
    expect(labels).toContain('ActualRecovery')
    expect(labels).not.toContain('ActualBypassOperationMode')
    expect(labels).not.toContain('Heating')
  })
})
