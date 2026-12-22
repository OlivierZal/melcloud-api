import type { AtwHotWaterState, AtwZoneState } from '../atw-state.ts'
import type { TemperatureRange } from '../temperature-range.ts'
import type { Temporal } from '../temporal.ts'
import {
  type HomeDeviceType,
  ClassicOperationModeStateHotWater,
  ClassicOperationModeStateZone,
  HomeAtwOperationalState,
  HomeAtwZoneMode,
} from '../constants.ts'
import {
  type HomeAtwDeviceCapabilities,
  type HomeAtwDeviceData,
  type HomeAtwValues,
  type HomeReportData,
  type Hour,
  type Result,
  mapResult,
  ok,
} from '../types/index.ts'
import { clampToRange } from '../utils.ts'
import type {
  ReportChartLineOptions,
  ReportChartPieOptions,
  ReportQuery,
} from './report-types.ts'
import { HomeBaseDeviceFacade, TEMPERATURE_UNIT } from './home-base-device.ts'
import {
  type HomeAtwEnergySeries,
  type HomeEnergySeriesQuery,
  getHomeAtwEnergyReport,
  getHomeAtwEnergySeries,
} from './home-energy.ts'
import {
  type HomeChartGridUnit,
  type HomeChartWindow,
  fetchHomeReportChunks,
  MAX_ANNOTATION_CHUNK_DAYS,
  resolveHomeFineWindow,
  resolveHomeReportWindow,
  shouldChartHomeBands,
  toHomeLineOptions,
  toHomeOperationModeOptions,
} from './home-report.ts'

// Mirrors the Classic hot-water derivation: the FTC operation mode marks
// active DHW production or a legionella cycle; every other mode reads idle.
const hotWaterStateFromOperationMode: Partial<
  Record<string, ClassicOperationModeStateHotWater>
> = {
  HotWater: ClassicOperationModeStateHotWater.dhw,
  LegionellaPrevention: ClassicOperationModeStateHotWater.legionellaPrevention,
}

// FTC `OperationMode` normalized to the cross-dialect state vocabulary;
// `Stop` reads idle and unknown firmware strings read `null` (no state).
const operationalStateFromOperationMode: Partial<
  Record<string, HomeAtwOperationalState>
> = {
  Cooling: HomeAtwOperationalState.cooling,
  FreezeStat: HomeAtwOperationalState.freezeStat,
  Heating: HomeAtwOperationalState.heating,
  HotWater: HomeAtwOperationalState.dhw,
  Idle: HomeAtwOperationalState.idle,
  LegionellaPrevention: HomeAtwOperationalState.legionellaPrevention,
  Stop: HomeAtwOperationalState.idle,
}

// Mirrors the Classic zone derivation minus its flag refinements: the
// `Idle{Zone}`/`Prohibit*` inputs are absent from the Home wire, so the
// zone state is the top-level `OperationMode` projection — the same one
// the MELCloud Home app displays (a running legionella cycle shows the
// zone as idle).
const zoneStateFromOperationMode: Partial<
  Record<string, ClassicOperationModeStateZone>
> = {
  Cooling: ClassicOperationModeStateZone.cooling,
  FreezeStat: ClassicOperationModeStateZone.freezeStat,
  Heating: ClassicOperationModeStateZone.heating,
}

// FTC zone operation modes normalized to the control basis. The external
// `*Thermostat` variants and unknown firmware strings degrade to the room
// modes so new FTC vocabulary can never break a consumer's sync.
const zoneModeFromWire: Partial<Record<string, HomeAtwZoneMode>> = {
  CoolFlowTemperature: HomeAtwZoneMode.flowCool,
  CoolRoomTemperature: HomeAtwZoneMode.roomCool,
  CoolThermostat: HomeAtwZoneMode.roomCool,
  HeatCurve: HomeAtwZoneMode.curve,
  HeatFlowTemperature: HomeAtwZoneMode.flow,
  HeatRoomTemperature: HomeAtwZoneMode.room,
  HeatThermostat: HomeAtwZoneMode.room,
}

const zoneRange = ({
  maxSetTemperature: max,
  minSetTemperature: min,
}: HomeAtwDeviceCapabilities): TemperatureRange => ({ max, min })

const tankRange = ({
  maxSetTankTemperature: max,
  minSetTankTemperature: min,
}: HomeAtwDeviceCapabilities): TemperatureRange => ({ max, min })

/**
 * Facade for a MELCloud Home ATW (air-to-water) device. Provides
 * typed access to zone setpoints, tank temperature, and ATW telemetry
 * endpoints (`comfort-graph`, `internaltemperatures`, interval energy).
 * @category Facades
 */
export class HomeDeviceAtwFacade extends HomeBaseDeviceFacade<HomeAtwDeviceData> {
  declare public readonly type: typeof HomeDeviceType.Atw

  /**
   * Whether the unit is forcing hot-water generation.
   * @returns `true` when forced, `false` otherwise.
   */
  public get forcedHotWaterMode(): boolean {
    return this.settingBool('ForcedHotWaterMode')
  }

  /**
   * Whether the device firmware reports cooling-mode support. Distinct
   * from {@link HomeAtwDeviceCapabilities.hasHeatZone1}/`hasHeatZone2`
   * (per-zone heat capability) — this flag mirrors the `HasCoolingMode`
   * setting from `/context`.
   * @returns `true` when the device reports cooling mode availability.
   */
  public get hasCoolingMode(): boolean {
    return this.settingBool('HasCoolingMode')
  }

  /**
   * Hot-water snapshot in the cross-dialect vocabulary — the same
   * `hotWater` read the Classic facade answers; the fields this wire
   * cannot say (`isEcoHotWater`, `maxTankTemperature`) read `null`.
   * @returns The hot-water snapshot.
   */
  public get hotWater(): AtwHotWaterState {
    return {
      isEcoHotWater: null,
      isForcedMode: this.forcedHotWaterMode,
      isProhibited: this.prohibitHotWater,
      lastLegionellaActivationEpochMs: null,
      maxTankTemperature: null,
      operationalState: this.hotWaterOperationalState,
      setTankWaterTemperature: this.setTankWaterTemperature,
      tankWaterTemperature: this.tankWaterTemperature,
    }
  }

  /**
   * Derived hot-water operational state, mirroring the Classic ATW
   * facade's `hotWater.operationalState`: forced production reads `dhw`,
   * a prohibit flag reads `prohibited`, otherwise the FTC operation mode
   * decides between `dhw`, `legionella` and `idle`.
   * @returns The derived hot-water state.
   */
  public get hotWaterOperationalState(): ClassicOperationModeStateHotWater {
    if (this.forcedHotWaterMode) {
      return ClassicOperationModeStateHotWater.dhw
    }
    return this.prohibitHotWater
      ? ClassicOperationModeStateHotWater.prohibited
      : (hotWaterStateFromOperationMode[this.operationMode] ??
          ClassicOperationModeStateHotWater.idle)
  }

  /**
   * Top-level derived operational state, the FTC {@link operationMode}
   * normalized to the Classic state vocabulary (`Stop` reads `idle`).
   * Unknown firmware strings read `null`.
   * @returns The derived state, or `null` when the mode is unknown.
   */
  public get operationalState(): HomeAtwOperationalState | null {
    return operationalStateFromOperationMode[this.operationMode] ?? null
  }

  /**
   * Zone-1 derived operational state: the top-level {@link operationMode}
   * projected onto the zone (`Heating`/`Cooling`/`FreezeStat` map through,
   * everything else — hot water, legionella, stop, unknown — reads
   * `idle`), matching what the MELCloud Home app displays. The Classic
   * flag refinements (`Idle{Zone}`, `Prohibit*`) do not exist on the
   * Home wire, so `prohibited` is never produced.
   * @returns The derived zone-1 state.
   */
  public get operationalStateZone1(): ClassicOperationModeStateZone {
    return (
      zoneStateFromOperationMode[this.operationMode] ??
      ClassicOperationModeStateZone.idle
    )
  }

  /**
   * Zone-2 derived operational state, or `null` when the unit is
   * single-zone. Same projection as {@link operationalStateZone1}.
   * @returns The derived zone-2 state, or `null`.
   */
  public get operationalStateZone2(): ClassicOperationModeStateZone | null {
    return this.#whenZone2(() => this.operationalStateZone1)
  }

  /**
   * Top-level operation mode advertised by the FTC controller. Values
   * include `Stop` and the heat/cool modes; the SDK does not narrow
   * further because the controller exposes other strings on some
   * firmware revisions.
   * @returns The raw mode string as reported by the FTC.
   */
  public get operationMode(): string {
    return this.setting('OperationMode')
  }

  /**
   * Active zone-1 control basis, normalized from the FTC zone operation
   * mode (`'HeatCurve'` reads `'curve'`, the external `*Thermostat`
   * variants and unknown firmware strings degrade to the room modes).
   * @returns The zone-1 mode.
   */
  public get operationModeZone1(): HomeAtwZoneMode {
    return this.#zoneMode('Zone1')
  }

  /**
   * Active zone-2 control basis, or `null` when the unit is single-zone.
   * Same normalization as {@link operationModeZone1}.
   * @returns The zone-2 mode, or `null`.
   */
  public get operationModeZone2(): HomeAtwZoneMode | null {
    return this.#whenZone2(() => this.#zoneMode('Zone2'))
  }

  /**
   * Outdoor temperature reported by the FTC, in degrees Celsius.
   * @returns Degrees Celsius as measured at the outdoor unit, `null` when
   * it reports none.
   */
  public get outdoorTemperature(): number | null {
    return this.settingNumber('OutdoorTemperature')
  }

  /**
   * Whether hot-water generation is currently inhibited.
   * @returns `true` when prohibited.
   */
  public get prohibitHotWater(): boolean {
    return this.settingBool('ProhibitHotWater')
  }

  /**
   * Last-reported zone-1 room temperature in degrees Celsius.
   * @returns Degrees Celsius for the zone-1 thermostat, `null` when it
   * reports none.
   */
  public get roomTemperatureZone1(): number | null {
    return this.settingNumber('RoomTemperatureZone1')
  }

  /**
   * Last-reported zone-2 room temperature, or `null` for single-zone units
   * and for a thermostat that reports none.
   * @returns The room temperature, or `null`.
   */
  public get roomTemperatureZone2(): number | null {
    return this.#whenZone2(() => this.settingNumber('RoomTemperatureZone2'))
  }

  /**
   * Configured tank-water target temperature in degrees Celsius.
   * @returns The setpoint, `null` when the unit reports none.
   */
  public get setTankWaterTemperature(): number | null {
    return this.settingNumber('SetTankWaterTemperature')
  }

  /**
   * Configured zone-1 target temperature in degrees Celsius.
   * @returns The setpoint, `null` when the unit reports none.
   */
  public get setTemperatureZone1(): number | null {
    return this.settingNumber('SetTemperatureZone1')
  }

  /**
   * Configured zone-2 target temperature, or `null` for single-zone units
   * and for a unit that reports none.
   * @returns The setpoint, or `null`.
   */
  public get setTemperatureZone2(): number | null {
    return this.#whenZone2(() => this.settingNumber('SetTemperatureZone2'))
  }

  /**
   * Last-reported tank water temperature in degrees Celsius.
   * @returns Degrees Celsius of the domestic hot-water tank, `null` when
   * the unit reports none.
   */
  public get tankWaterTemperature(): number | null {
    return this.settingNumber('TankWaterTemperature')
  }

  /**
   * Setpoint granularity in °C, straight from the FTC's advertised
   * increment — the ATW counterpart of the ATA derivation from
   * `hasHalfDegreeIncrements`.
   * @returns The advertised increment (typically `0.5` or `1`).
   */
  public get temperatureStep(): number {
    return this.capabilities.temperatureIncrement
  }

  /**
   * Zone-1 snapshot in the cross-dialect vocabulary — the same `zone1`
   * read the Classic facade answers; the flag refinements this wire
   * cannot say read `null`.
   * @returns The Zone 1 state snapshot.
   */
  public get zone1(): AtwZoneState {
    return this.#zoneState('Zone1')
  }

  /**
   * Zone-2 snapshot, or `null` on a single-zone unit — the nullable
   * capability shape both dialects share.
   * @returns The Zone 2 state snapshot, or `null`.
   */
  public get zone2(): AtwZoneState | null {
    return this.#whenZone2(() => this.#zoneState('Zone2'))
  }

  /**
   * Fetches the energy report as line chart data — the Home counterpart
   * of the Classic `getEnergyReport` contract, with one consumed and
   * one produced series in `kWh`: hour buckets on a one-day span, the
   * unit's own calendar days beyond; a bucket the wire omits (idle)
   * charts as `0`.
   * @param query - Optional ISO date range.
   * @returns Structured line chart options (`kWh`), or a typed failure:
   * `not-found` when the registry no longer holds the id.
   */
  public async getEnergyReport(
    query?: ReportQuery,
  ): Promise<Result<ReportChartLineOptions>> {
    return this.onUnitClock(async (zone) =>
      getHomeAtwEnergyReport(this.api, this.id, {
        window: resolveHomeReportWindow(query, this.chartTimezone),
        zone,
      }),
    )
  }

  /**
   * Fetches the hourly energy of this device as the normalized series,
   * one per direction: each bucket's start as an epoch-ms instant, its
   * energy in kilowatt-hours, oldest first. Hour buckets are the finest
   * grain the wire serves, on the unit's own clock, and the hour in
   * progress is there and grows. A garbled sample degrades
   * field-by-field to `null` — never `NaN` — and keeps its entry.
   * @param query - Read window.
   * @returns The normalized series per direction, or a typed failure:
   * `not-found` when the registry no longer holds the id.
   */
  public async getEnergySeries(
    query: HomeEnergySeriesQuery,
  ): Promise<Result<HomeAtwEnergySeries>> {
    return this.onUnitClock(async (zone) =>
      getHomeAtwEnergySeries(this.api, this.id, { query, zone }),
    )
  }

  /**
   * Fetches the fine temperature chart — the merged comfort-graph and
   * internal-temperatures series with operation-mode background bands,
   * over the whole of today on a five-minute grid, or over one specific
   * hour on a minute grid. The Home counterpart of the Classic
   * `getHourlyTemperatures` contract (a superset: the Classic hourly
   * wire only carries the internal series).
   * @param hour - Optional hour of today (0-23); omitted covers today.
   * @returns Structured line chart options (`°C`), or a typed failure.
   */
  public async getHourlyTemperatures(
    hour?: Hour,
  ): Promise<Result<ReportChartLineOptions>> {
    return this.#fetchTemperatureChart(
      resolveHomeFineWindow(hour, this.chartTimezone),
    )
  }

  /**
   * Fetches the internal-temperatures chart (flow/return/tank/zone
   * series resampled on a regular grid) — the Home counterpart of the
   * Classic `getInternalTemperatures` contract.
   * @param query - Optional ISO date range.
   * @returns Structured line chart options (`°C`), or a typed failure.
   */
  public async getInternalTemperatures(
    query?: ReportQuery,
  ): Promise<Result<ReportChartLineOptions>> {
    return this.fetchResampledChart(
      async (params) => this.api.getAtwInternalTemperatures(this.id, params),
      query,
    )
  }

  /**
   * Aggregates the comfort-graph operation-mode bands into pie chart
   * data — the Home counterpart of the Classic `getOperationModes`
   * contract: same mode vocabulary, values in fractional days over the
   * window, unannotated time as `Stop`.
   * @param query - Optional ISO date range.
   * @returns Structured pie chart options, or a typed failure.
   */
  public async getOperationModes(
    query?: ReportQuery,
  ): Promise<Result<ReportChartPieOptions>> {
    const window = resolveHomeReportWindow(query, this.chartTimezone)
    return this.onUnitClock(async (zone) =>
      mapResult(
        await fetchHomeReportChunks(
          async (params) => this.#fetchAnnotations(params),
          window,
          MAX_ANNOTATION_CHUNK_DAYS,
        ),
        (reports) => toHomeOperationModeOptions(reports, { window, zone }),
      ),
    )
  }

  /**
   * Fetches the temperature history as line chart data — the merged
   * comfort-graph and internal-temperatures series resampled on a
   * regular grid, with operation-mode background bands. The Home
   * counterpart of the Classic `getTemperatures` contract (a superset:
   * the Classic temperatures wire has no flow/return series and no mode
   * bands).
   * @param query - Optional ISO date range.
   * @returns Structured line chart options (`°C`), or a typed failure.
   */
  public async getTemperatures(
    query?: ReportQuery,
  ): Promise<Result<ReportChartLineOptions>> {
    return this.#fetchTemperatureChart({
      window: resolveHomeReportWindow(query, this.chartTimezone),
    })
  }

  /**
   * Pushes a partial ATW setpoint update — the base pipeline narrowed
   * to the ATW payload, with zone setpoints clamped to
   * `[minSetTemperature, maxSetTemperature]` and the tank setpoint to
   * `[minSetTankTemperature, maxSetTankTemperature]`.
   * @param values - Partial setpoint payload.
   * @throws A {@link NoChangesError} when `values` carries no defined value.
   */
  public override async updateValues(values: HomeAtwValues): Promise<void> {
    await super.updateValues(values)
  }

  protected override clampValues({
    setTankWaterTemperature: tank,
    setTemperatureZone1: zone1,
    setTemperatureZone2: zone2,
  }: HomeAtwValues): {
    setTankWaterTemperature?: number
    setTemperatureZone1?: number
    setTemperatureZone2?: number
  } {
    const zone = zoneRange(this.capabilities)
    return {
      ...(typeof tank === 'number' && {
        setTankWaterTemperature: clampToRange(
          tank,
          tankRange(this.capabilities),
        ),
      }),
      ...(typeof zone1 === 'number' && {
        setTemperatureZone1: clampToRange(zone1, zone),
      }),
      ...(typeof zone2 === 'number' && {
        setTemperatureZone2: clampToRange(zone2, zone),
      }),
    }
  }

  // The pie only reads the annotations: each chunk's minute-grained
  // sample payload is dropped before the merge piles them up on the
  // host's constrained heap.
  async #fetchAnnotations(params: {
    from: string
    period: string
    to: string
  }): Promise<Result<HomeReportData[]>> {
    return mapResult(
      await this.api.getTemperatures(this.id, params),
      (reports) => reports.map((report) => ({ ...report, datasets: [] })),
    )
  }

  // Shared pipeline of `getTemperatures` and `getHourlyTemperatures`:
  // both merge the comfort-graph (room/set/outside + mode annotations)
  // with the internal-temperatures report (flow/return/tank), only the
  // window and grid resolution differ. Comfort-graph first so its tank
  // series wins the dedup and the band annotations are present. Beyond
  // the band window (the hourly grid) the annotations are dropped —
  // a daily grid inflates them into a solid wall, and the Weekly wire
  // truncates them anyway.
  async #fetchTemperatureChart({
    cutoff,
    gridUnit,
    window,
  }: {
    window: HomeChartWindow
    cutoff?: Temporal.ZonedDateTime | undefined
    gridUnit?: HomeChartGridUnit | undefined
  }): Promise<Result<ReportChartLineOptions>> {
    return this.onUnitClock(async (zone) => {
      const [comfort, internal] = await Promise.all([
        fetchHomeReportChunks(
          async (params) => this.api.getTemperatures(this.id, params),
          window,
        ),
        fetchHomeReportChunks(
          async (params) =>
            this.api.getAtwInternalTemperatures(this.id, params),
          window,
        ),
      ])
      if (!comfort.ok) {
        return comfort
      }
      if (!internal.ok) {
        return internal
      }
      const reports = [...comfort.value, ...internal.value]
      return ok(
        toHomeLineOptions({
          ...(gridUnit !== undefined && { gridUnit }),
          cutoff,
          locale: this.api.locale,
          reports: shouldChartHomeBands(window)
            ? reports
            : reports.map((report) => ({ ...report, annotations: [] })),
          unit: TEMPERATURE_UNIT,
          window,
          zone,
        }),
      )
    })
  }

  // Zone-2 accessors share the single-zone null: the capability flag is
  // the only wire signal a second zone exists. Lazy on purpose — the
  // zone-2 settings are not even read on single-zone units.
  #whenZone2<T>(read: () => T): T | null {
    return this.capabilities.hasZone2 ? read() : null
  }

  // The cross-dialect zone snapshot: flags null (absent from this
  // wire), the operational state the shared top-level projection, the
  // control basis from the zone's own setting.
  // The zone's control basis, wire-normalized: the external
  // `*Thermostat` variants and unknown firmware strings degrade to the
  // room modes so new FTC vocabulary can never break a consumer's sync.
  #zoneMode(zone: 'Zone1' | 'Zone2'): HomeAtwZoneMode {
    return (
      zoneModeFromWire[this.setting(`OperationMode${zone}`)] ??
      HomeAtwZoneMode.room
    )
  }

  #zoneState(zone: 'Zone1' | 'Zone2'): AtwZoneState {
    return {
      isCoolingProhibited: null,
      isHeatingProhibited: null,
      isIdle: null,
      isInCoolMode: null,
      isInHeatMode: null,
      operationalState: this.operationalStateZone1,
      operationMode: this.#zoneMode(zone),
      roomTemperature: this.settingNumber(`RoomTemperature${zone}`),
      setTemperature: this.settingNumber(`SetTemperature${zone}`),
    }
  }
}
