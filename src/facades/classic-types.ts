import type {
  ClassicErrorLog,
  ClassicErrorLogQuery,
} from '../api/classic-types.ts'
import type {
  ClassicBaseBuilding,
  ClassicBaseDevice,
  ClassicDeviceAny,
} from '../entities/classic-types.ts'
import type {
  AvailabilityAware,
  FaultAware,
  Identifiable,
} from '../entities/types.ts'
import type { HomeOperationMode } from '../enum-mappings.ts'
import type { HolidayModeState, HolidayModeUpdate } from '../holiday-mode.ts'
import type { ProtectionState, ProtectionUpdate } from '../protection.ts'
import type { TemperatureRange } from '../temperature-range.ts'
import type {
  ClassicEnergyData,
  ClassicGetDeviceData,
  ClassicGroupState,
  ClassicHotWaterState,
  ClassicListDeviceData,
  ClassicSetDeviceData,
  ClassicTilesData,
  ClassicUpdateDeviceData,
  ClassicZoneSettings,
  ClassicZoneState,
  Hour,
  Result,
} from '../types/index.ts'
import {
  type ClassicLabelType,
  type ClassicOperationMode,
  type HomeAtwOperationalState,
  ClassicDeviceType,
} from '../constants.ts'
import type {
  ReportChartLineOptions,
  ReportChartPieOptions,
  ReportQuery,
} from './report-types.ts'

/**
 * Facade for a MELCloud building, combining zone settings with super device
 * operations.
 * @category Facades
 */
export interface ClassicBuildingFacade
  extends ClassicBaseBuilding, ClassicZoneFacade {
  /**
   * Fetch the latest building zone settings after syncing devices.
   */
  readonly fetch: () => Promise<ClassicZoneSettings>
}

/**
 * Facade for Air-to-Air (ATA) devices, exposing the ATA group operations on
 * a single device by treating it as a group of one — MELCloud's native group
 * endpoints only address zones (building/floor/area), so a device emulates
 * them against its own state.
 * @category Facades
 */
export interface ClassicDeviceAtaFacade extends ClassicDeviceFacade<
  typeof ClassicDeviceType.Ata
> {
  /**
   * Setpoint granularity in °C, from the unit's advertised half-degree
   * capability: `1` on a unit that says it holds whole degrees only,
   * `0.5` otherwise. A read: a setpoint write is rounded to the half
   * degree whatever it says.
   */
  readonly temperatureStep: number
  /**
   * Read this device's current state projected as a group state.
   */
  readonly getGroup: () => Promise<Result<ClassicGroupState>>
  /**
   * Member operation modes in the one group vocabulary
   * (Classic-numbered), treating the device as a group of one — no wire
   * call.
   * @param options - Member filter.
   * @param options.poweredOnly - `true` answers empty when the unit is
   * powered off.
   * @returns The device's own mode, alone or absent.
   */
  readonly getMemberOperationModes: (options: {
    poweredOnly: boolean
  }) => ClassicOperationMode[]
  /**
   * Setpoint bounds enforced for an operation mode — the cross-dialect
   * read: a caller needs no knowledge of which API backs the device.
   * @param mode - Operation mode to resolve; left out or `null`, the
   * active one.
   * @returns The interval, or `null` for a mode outside the known
   * vocabulary, or one the unit advertises no interval for (the
   * setpoint then goes unclamped).
   */
  readonly getTemperatureRange: (
    mode?: ClassicOperationMode | HomeOperationMode | null,
  ) => TemperatureRange | null
  /**
   * Apply a group state to this device.
   */
  readonly updateGroupState: (state: ClassicGroupState) => Promise<void>
}

/**
 * Facade for Air-to-Water (ATW) devices with hot water and zone state access.
 * @category Facades
 */
export interface ClassicDeviceAtwFacade extends ClassicDeviceFacade<
  typeof ClassicDeviceType.Atw
> {
  /**
   * Current hot water state.
   */
  readonly hotWater: ClassicHotWaterState
  /**
   * Top-level derived operational state in the cross-dialect
   * vocabulary, or `null` for an out-of-vocabulary wire number.
   */
  readonly operationalState: HomeAtwOperationalState | null
  /**
   * Current zone 1 state.
   */
  readonly zone1: ClassicZoneState
  /**
   * Current zone 2 state, or `null` on a single-zone unit.
   */
  readonly zone2: ClassicZoneState | null
}

/**
 * Facade for Energy Recovery Ventilation (ERV) devices — exactly the
 * generic device surface: the ERV ventilation-mode filtering refines
 * behavior, not shape, so the published name exists for symmetry with
 * the other device types.
 * @category Facades
 */
export type ClassicDeviceErvFacade = ClassicDeviceFacade<
  typeof ClassicDeviceType.Erv
>

/**
 * Facade for an individual MELCloud device with type-safe data access and
 * control.
 * @template T - Device type discriminator narrowing device data, update
 * payloads, and report shapes.
 * @category Facades
 */
export interface ClassicDeviceFacade<T extends ClassicDeviceType>
  extends AvailabilityAware, ClassicBaseDevice<T>, ClassicFacade, FaultAware {
  /**
   * Bitfield flags mapping each updatable property to its effective flag value.
   */
  readonly flags: Record<keyof ClassicUpdateDeviceData<T>, number>
  /**
   * Whether the unit is powered on.
   */
  readonly power: boolean
  /**
   * Last-reported Wi-Fi signal strength, in dBm.
   */
  readonly rssi: number
  /**
   * Fetch the latest device data after syncing.
   */
  readonly fetch: () => Promise<Readonly<ClassicListDeviceData<T>>>
  /**
   * Fetch energy consumption report. ATA and ATW only.
   */
  readonly getEnergy: (
    query: ReportQuery,
  ) => Promise<Result<ClassicEnergyData<T>>>
  /**
   * Fetch the energy report as line chart data (`kWh` buckets). ATA and
   * ATW only: types without an energy report resolve an empty chart.
   */
  readonly getEnergyReport: (
    query?: ReportQuery,
  ) => Promise<Result<ReportChartLineOptions>>
  /**
   * Fetch hourly temperature report. ATW only.
   */
  readonly getHourlyTemperatures: (
    hour?: Hour,
  ) => Promise<Result<ReportChartLineOptions>>
  /**
   * Fetch internal temperature report. ATW only.
   */
  readonly getInternalTemperatures: (
    query?: ReportQuery,
  ) => Promise<Result<ReportChartLineOptions>>
  /**
   * Fetch operation mode usage as pie chart data.
   */
  readonly getOperationModes: (
    query?: ReportQuery,
  ) => Promise<Result<ReportChartPieOptions>>
  /**
   * Fetch temperature history as line chart data.
   */
  readonly getTemperatures: (
    query?: ReportQuery,
  ) => Promise<Result<ReportChartLineOptions>>
  /**
   * Fetch tile overview data, optionally selecting a specific device.
   */
  readonly getTiles: (
    device?: boolean | ClassicDeviceAny,
  ) => Promise<Result<ClassicTilesData>>
  /**
   * Fetch current device values from the Classic API; on success the
   * registry model catches up with the answer.
   */
  readonly getValues: () => Promise<Result<ClassicGetDeviceData<T>>>
  /**
   * Send updated device values, clamping temperatures to valid ranges.
   * A change set the synced state already holds is refused with
   * `NoChangesError`, before any wire call.
   */
  readonly updateValues: (
    data: ClassicUpdateDeviceData<T>,
  ) => Promise<ClassicSetDeviceData<T>>
}

/**
 * Union of all device facade types.
 * @category Facades
 */
export type ClassicDeviceFacadeAny =
  ClassicDeviceAtaFacade | ClassicDeviceAtwFacade | ClassicDeviceErvFacade

/**
 * Chartable slice of an `EnergyCost/Report` payload, produced by the
 * per-device-type `extractEnergyReport` hook: the bucket labels straight
 * from the wire plus one named series per charted bucket array.
 * @category Facades
 */
export interface ClassicEnergyReportExtract {
  readonly labels: readonly number[]
  readonly labelType: ClassicLabelType
  readonly series: readonly {
    readonly data: readonly number[]
    readonly name: string
  }[]
}

/**
 * Base facade contract shared by all facade types (building, floor, area,
 * device).
 * @category Facades
 */
export interface ClassicFacade extends Identifiable {
  /**
   * All devices managed by this facade.
   */
  readonly devices: readonly ClassicDeviceAny[]
  /**
   * Whether the underlying entity still exists in the registry.
   * Non-throwing staleness check — see {@link EntityNotFoundError} for the
   * throwing counterpart surfaced by other accessors.
   */
  readonly exists: boolean
  /**
   * Retrieve the error log for all devices in this facade.
   */
  readonly getErrorLog: (
    query: ClassicErrorLogQuery,
  ) => Promise<Result<ClassicErrorLog>>
  /**
   * Get the current frost protection settings, `null` when never configured.
   */
  readonly getFrostProtection: () => Promise<Result<ProtectionState | null>>
  /**
   * Get the current holiday mode settings, `null` when never configured.
   */
  readonly getHolidayMode: () => Promise<Result<HolidayModeState | null>>
  /**
   * Fetch WiFi signal strength report as line chart data.
   */
  readonly getSignalStrength: (
    hour?: Hour,
  ) => Promise<Result<ReportChartLineOptions>>
  /**
   * Fetch tile overview data, optionally selecting a specific device.
   */
  readonly getTiles: (
    device?: false | ClassicDeviceAny,
  ) => Promise<Result<ClassicTilesData>>
  /**
   * Trigger a sync callback for downstream consumers.
   */
  readonly notifySync: (params?: {
    type?: ClassicDeviceType | undefined
  }) => Promise<void>
  /**
   * Update frost protection settings with temperature clamping.
   */
  readonly updateFrostProtection: (update: ProtectionUpdate) => Promise<void>
  /**
   * Enable or disable holiday mode.
   */
  readonly updateHolidayMode: (update: HolidayModeUpdate) => Promise<void>
  /**
   * Turn all devices in this facade on or off.
   */
  readonly updatePower: (value?: boolean) => Promise<void>
}

/**
 * Facade for zones (building, floor, area) that contain multiple ATA devices
 * supporting group operations.
 * @category Facades
 */
export interface ClassicZoneFacade extends ClassicFacade {
  /**
   * The group state of the zone's ATA units, as last synced: the shared
   * value where they agree, `null` where they differ — no wire call.
   */
  readonly getGroup: () => Promise<Result<ClassicGroupState>>
  /**
   * Member operation modes in the one group vocabulary
   * (Classic-numbered), projected from the ATA members' synced states —
   * no wire call.
   * @param options - Member filter.
   * @param options.poweredOnly - `true` keeps only powered-on members.
   * @returns One mode per kept ATA member, in member order.
   */
  readonly getMemberOperationModes: (options: {
    poweredOnly: boolean
  }) => ClassicOperationMode[]
  /**
   * The setpoint range the ATA units share for an operation mode, off
   * what they held at the last sync, or after the last write: no
   * request is sent. A group is sent one setpoint, so it answers a
   * range only where it is every unit's.
   * @param mode - Operation mode to resolve; left out or `null` (what a
   * group state reads where its units differ), each unit is read in the
   * mode it is in.
   * @returns The interval every ATA unit resolves, or `null` when they
   * resolve different ones, when one resolves none, or when there is no
   * ATA unit.
   */
  readonly getTemperatureRange: (
    mode?: ClassicOperationMode | HomeOperationMode | null,
  ) => TemperatureRange | null
  /**
   * Update the group state for all ATA devices. On a zone, a setpoint
   * goes out within the range the units share, where they share one.
   */
  readonly updateGroupState: (state: ClassicGroupState) => Promise<void>
}

/**
 * Type guard that narrows a device facade to the ATA variant.
 * @param facade - The device facade to check.
 * @returns Whether the facade is an ATA facade.
 * @category Facades
 */
export const isClassicAtaFacade = (
  facade: ClassicDeviceFacade<ClassicDeviceType>,
): facade is ClassicDeviceAtaFacade => facade.type === ClassicDeviceType.Ata

/**
 * Type guard that narrows a device facade to the ATW variant. Allows consumers
 * to safely access `hotWater` and `zone1` without type assertions.
 * @param facade - The device facade to check.
 * @returns Whether the facade is an ATW facade.
 * @category Facades
 */
export const isClassicAtwFacade = (
  facade: ClassicDeviceFacade<ClassicDeviceType>,
): facade is ClassicDeviceAtwFacade => facade.type === ClassicDeviceType.Atw

/**
 * Type guard that narrows a device facade to the ERV variant.
 * @param facade - The device facade to check.
 * @returns Whether the facade is an ERV facade.
 * @category Facades
 */
export const isClassicErvFacade = (
  facade: ClassicDeviceFacade<ClassicDeviceType>,
): facade is ClassicDeviceFacade<typeof ClassicDeviceType.Erv> =>
  facade.type === ClassicDeviceType.Erv
