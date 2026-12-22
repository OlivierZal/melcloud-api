import { SESSION_REFRESH_AHEAD_MS } from '@olivierzal/api-core/time-units'

import { ClassicDeviceType, ClassicLanguage } from '../constants.ts'
import { setting, syncDevices } from '../decorators/index.ts'
import {
  type ClassicCommunicationEvent,
  type ClassicDeviceAny,
  ClassicRegistry,
  readCommunicationSilence,
} from '../entities/index.ts'
import { resolveErrorLogWindow } from '../error-log.ts'
import {
  AuthenticationError,
  AuthenticationThrottledError,
} from '../errors/index.ts'
import { isSessionExpired } from '../resilience/index.ts'
import { Temporal } from '../temporal.ts'
import {
  type ClassicAreaDataAny,
  type ClassicBuildingWithStructure,
  type ClassicEnergyData,
  type ClassicEnergyPostData,
  type ClassicErrorLogData,
  type ClassicErrorLogPostData,
  type ClassicFailureData,
  type ClassicFrostProtectionData,
  type ClassicFrostProtectionPostData,
  type ClassicGetDeviceData,
  type ClassicGetDeviceDataParams,
  type ClassicGetGroupData,
  type ClassicGetGroupPostData,
  type ClassicHolidayModeData,
  type ClassicHolidayModePostData,
  type ClassicListDeviceAny,
  type ClassicLoginData,
  type ClassicLoginPostData,
  type ClassicOperationModeLogData,
  type ClassicReportData,
  type ClassicReportPostData,
  type ClassicSetDeviceData,
  type ClassicSetDevicePostData,
  type ClassicSetGroupPostData,
  type ClassicSetPowerPostData,
  type ClassicSettingsParams,
  type ClassicSuccessData,
  type ClassicTemperatureLogPostData,
  type ClassicTilesData,
  type ClassicTilesPostData,
  type Hour,
  type LoginCredentials,
  type Result,
  err,
  mapResult,
  ok,
} from '../types/index.ts'
import { createKeyGuard, isUninitializedWireDate, toEpochMs } from '../utils.ts'
import {
  type ClassicDeviceDropReason,
  type ClassicDroppedDevice,
  ClassicBuildingListSchema,
  ClassicEnergyDataSchema,
  ClassicLoginDataSchema,
  inspectClassicListingEntry,
  parseOrThrow,
} from '../validation/index.ts'
import type {
  ClassicAPIAdapter,
  ClassicAPIConfig,
  ClassicErrorLog,
  ClassicErrorLogQuery,
} from './classic-types.ts'
import { BaseAPI } from './base.ts'

const deviceTypeNames = {
  [ClassicDeviceType.Ata]: 'Ata',
  [ClassicDeviceType.Atw]: 'Atw',
  [ClassicDeviceType.Erv]: 'Erv',
} satisfies Record<ClassicDeviceType, string>

const API_BASE_URL = 'https://app.melcloud.com/Mitsubishi.Wifi.Client'
const APP_VERSION = '1.38.4.0'

const DEFAULT_SYNC_INTERVAL_MINUTES = 5

const LOGIN_THROTTLE_ERROR_ID = 6

// MELCloud's own reason code for a refused ClientLogin3, carried by the
// message because nothing else carries it: a refusal is a 200 with
// `LoginData: null`, so there is no HttpError cause for the "Session
// resume failed:" line to print, and without the code a wrong password
// and a server-side refusal read alike.
const describeRefusal = (errorId: number | null | undefined): string =>
  typeof errorId === 'number'
    ? `MELCloud Classic rejected the credentials (ErrorId ${String(errorId)})`
    : 'MELCloud Classic rejected the credentials'

const isLanguage = createKeyGuard(ClassicLanguage)

const formatErrors = (errors: Record<string, readonly string[]>): string =>
  Object.entries(errors)
    .map(([error, messages]) => `${error}: ${messages.join(', ')}`)
    .join('\n')

// Collect all areas from both building-level and floor-level
const collectAreas = function* (
  buildings: ClassicBuildingWithStructure[],
): Generator<ClassicAreaDataAny> {
  for (const {
    Structure: { Areas: areas, Floors: floors },
  } of buildings) {
    yield* areas
    for (const { Areas: floorAreas } of floors) {
      yield* floorAreas
    }
  }
}

// Collect all devices from every level of the hierarchy
const collectDevices = function* (
  buildings: ClassicBuildingWithStructure[],
): Generator<ClassicListDeviceAny> {
  for (const {
    Structure: { Areas: areas, Devices: devices, Floors: floors },
  } of buildings) {
    yield* devices
    for (const { Devices: areaDevices } of areas) {
      yield* areaDevices
    }
    for (const { Areas: floorAreas, Devices: floorDevices } of floors) {
      yield* floorDevices
      for (const { Devices: floorAreaDevices } of floorAreas) {
        yield* floorAreaDevices
      }
    }
  }
}

// A unit is named by TYPE and ID only, on every line: the name its
// owner gave it is personal data and never reaches a log.
const describeUnit = ({ id, type }: ClassicDeviceAny): string =>
  `${deviceTypeNames[type].toUpperCase()} unit ${String(id)}`

const DROP_REASON_LABELS = {
  'malformed-header': 'malformed header',
  'unmodelled-type': 'unmodelled device type',
} satisfies Record<ClassicDeviceDropReason, string>

const describeDroppedDevice = ({ id, reason }: ClassicDroppedDevice): string =>
  `device ${id === null ? 'unknown' : String(id)} (${DROP_REASON_LABELS[reason]})`

/**
 * Keeps only the devices this SDK models in one listing container,
 * leaving every other field of that container untouched.
 * @template T - The container shape, preserved verbatim.
 * @param container - A building, floor or area carrying `Devices`.
 * @param shouldKeep - The cycle's collecting predicate, so an entry
 * dropped at this nesting level is still reported by the boundary.
 * @returns The same container, minus the unmodelled entries.
 */
const withModelledDevices = <
  T extends { readonly Devices: readonly unknown[] },
>(
  container: T,
  shouldKeep: (device: unknown) => boolean,
): T => ({
  ...container,
  Devices: container.Devices.filter((device) => shouldKeep(device)),
})

// Classic serves its reports, logs, tiles and group reads over POST.
// Declared idempotent, they are reads to api-core: retried on a
// transient failure like a GET, and holding no sync tick. The writes
// below stay plain POSTs — a retry re-sends a read, never a write.
// The nightly `EnergyCost/Report` burst motivated it (2026-10).
const READ_OVER_POST = { idempotent: true } as const

/**
 * Main MELCloud Classic API client. Handles authentication, device syncing, and
 * all ClassicAPI endpoint calls. Uses a private constructor — create instances
 * via {@link ClassicAPI.create}.
 * @category API Clients
 */
export class ClassicAPI extends BaseAPI implements ClassicAPIAdapter {
  /**
   * BCP-47 locale supplied via {@link ClassicAPIConfig.locale}, or
   * `undefined` when unset. Surfaced through {@link ClassicAPIAdapter}
   * so facades thread it into `getChartLineOptions` and report labels
   * stay consistent with the configured locale without a mutable global.
   * @returns The configured BCP-47 locale tag, or `undefined`.
   */
  public get locale(): string | undefined {
    return this.#locale
  }

  /**
   * In-memory entity registry populated by `fetch` / `list`.
   * @returns The registry instance.
   */
  public get registry(): ClassicRegistry {
    return this.#registry
  }

  /**
   * IANA timezone supplied via {@link ClassicAPIConfig.timezone},
   * or `undefined` when unset. Surfaced through {@link ClassicAPIAdapter}
   * so facades can anchor their "now" defaults to the Classic timezone
   * rather than the host runtime timezone.
   * @returns The configured IANA timezone identifier, or `undefined`.
   */
  public get timezone(): string | undefined {
    return this.#timezone
  }

  #language = 'en'

  readonly #locale: string | undefined

  readonly #registry = new ClassicRegistry()

  readonly #timezone: string | undefined

  @setting
  private accessor contextKey = ''

  private constructor(config: ClassicAPIConfig = {}) {
    const { language, locale, password, timezone, username } = config
    super(config, {
      defaultSyncIntervalMinutes: DEFAULT_SYNC_INTERVAL_MINUTES,
      httpConfig: { baseURL: API_BASE_URL },
      logLabel: '[Classic]',
    })
    this.#locale = locale
    this.#timezone = timezone
    if (language !== undefined) {
      this.#language = language
    }
    this.applyCredentials(username, password)
  }

  /**
   * Create and initialize a MELCloud Classic API instance.
   *
   * Delegates post-construction setup to {@link BaseAPI.initialize}
   * so the #1281-class invariant is enforced uniformly: no path that
   * ends signed in skips the listing. On return the registry is
   * populated, or the instance is in an empty state the log explains:
   * no credentials and no persisted session, a sign-in that failed,
   * or a listing that could not be read over a session that stands,
   * which the next sync reads again.
   * @param config - Optional configuration for the Classic API client.
   * @returns The initialized ClassicAPI instance.
   */
  public static async create(config?: ClassicAPIConfig): Promise<ClassicAPI> {
    const api = new ClassicAPI(config)
    await api.start(config?.shouldResumeSessionInBackground === true)
    return api
  }

  /**
   * Fetch all buildings, sync the model registry, and schedule the next
   * auto-sync.
   * @returns The list of fetched buildings.
   */
  public override async fetch(): Promise<ClassicBuildingWithStructure[]> {
    return this.runBestEffortSyncCycle(async () => this.#syncCycle())
  }

  /**
   * Read the energy report of one ATA or ATW device over a date range,
   * from `/EnergyCost/Report`. One schema covers both payload shapes
   * and validates the answer.
   * @template T - Device type of the target, named by the caller: it
   * narrows the payload type, and nothing checks it at runtime.
   * @param options - Body of the read.
   * @param options.postData - Device id and ISO date range.
   * @returns The energy payload, or a typed failure.
   */
  public async getEnergy<T extends ClassicDeviceType>({
    postData,
  }: {
    postData: ClassicEnergyPostData
  }): Promise<Result<ClassicEnergyData<T>>> {
    // The generic T is erased at runtime; the ATA/ATW union schema
    // covers every energy-capable device type (ERV has no energy data),
    // so one runtime schema validates all reachable payloads.
    return this.safeRequest<ClassicEnergyData<T>>(
      'post',
      '/EnergyCost/Report',
      { ...READ_OVER_POST, data: postData, schema: ClassicEnergyDataSchema },
    )
  }

  /**
   * Read the raw error-log entries of the given devices from
   * `/Report/GetUnitErrorLog2` — the wire read behind
   * {@link getErrorLog}, which parses and pages them.
   * @param options - Body of the read.
   * @param options.postData - Device ids, and the date range or the
   * rolling `Duration` to cover.
   * @returns The wire entries or, when MELCloud refuses the query, its
   * failure payload; a typed failure when the request itself fails.
   */
  public async getErrorEntries({
    postData,
  }: {
    postData: ClassicErrorLogPostData
  }): Promise<Result<ClassicErrorLogData[] | ClassicFailureData>> {
    return this.safeRequest<ClassicErrorLogData[] | ClassicFailureData>(
      'post',
      '/Report/GetUnitErrorLog2',
      { ...READ_OVER_POST, data: postData },
    )
  }

  /**
   * Retrieve a parsed, paginated error log for the specified devices.
   * Filters out entries with invalid dates or empty messages.
   * @param query - The error log query parameters (date range, pagination).
   * @param deviceIds - ClassicDevice IDs to fetch errors for; defaults to all
   * devices.
   * @returns Parsed error log with pagination metadata, or a typed failure.
   */
  public async getErrorLog(
    query: ClassicErrorLogQuery,
    deviceIds: number[] = this.#registry.getDevices().map(({ id }) => id),
  ): Promise<Result<ClassicErrorLog>> {
    const { fromDate, nextFromDate, nextToDate, toDate } =
      resolveErrorLogWindow(query, this.#timezone)
    return mapResult(
      await this.#getErrorLog(
        deviceIds,
        Temporal.PlainDate.from(fromDate),
        Temporal.PlainDate.from(toDate),
      ),
      (errorLog) => ({
        entries: errorLog
          .flatMap(
            ({
              DeviceId: errorDeviceId,
              ErrorMessage: errorMessage,
              StartDate: startDate,
            }) => {
              // Only the year-1 sentinel gets filtered; an unparseable
              // date does NOT short-circuit — the entry is kept, its
              // `atEpochMs` reading `null`.
              if (isUninitializedWireDate(startDate)) {
                return []
              }
              const message = errorMessage?.trim() ?? ''
              return message === ''
                ? []
                : {
                    at: startDate,
                    // Classic timestamps are building-local wall
                    // clock; the client's configured timezone is the
                    // anchor the facades already speak.
                    atEpochMs: toEpochMs(startDate, this.#timezone),
                    deviceId: errorDeviceId,
                    message,
                  }
            },
          )
          .toReversed(),
        fromDate,
        nextFromDate,
        nextToDate,
      }),
    )
  }

  /**
   * Read the frost-protection settings of a building, floor, area or
   * device from `/FrostProtection/GetSettings`.
   * @param options - Query of the read.
   * @param options.params - Target id and the MELCloud table naming
   * its level.
   * @returns The settings, or a typed failure.
   */
  public async getFrostProtection({
    params,
  }: {
    params: ClassicSettingsParams
  }): Promise<Result<ClassicFrostProtectionData>> {
    return this.safeRequest<ClassicFrostProtectionData>(
      'get',
      '/FrostProtection/GetSettings',
      { params },
    )
  }

  /**
   * Read the state MELCloud holds for the ATA group of a building,
   * floor or area, from `/Group/Get`. It fails for some buildings whose
   * units the listing gives well: a zone facade's `getGroup` reads the
   * units instead.
   * @param options - Body of the read.
   * @param options.postData - The zone the group covers.
   * @returns The group's specification and state, or a typed failure.
   */
  public async getGroup({
    postData,
  }: {
    postData: ClassicGetGroupPostData
  }): Promise<Result<ClassicGetGroupData>> {
    return this.safeRequest<ClassicGetGroupData>('post', '/Group/Get', {
      ...READ_OVER_POST,
      data: postData,
    })
  }

  /**
   * Read the holiday-mode settings of a building, floor, area or
   * device from `/HolidayMode/GetSettings`.
   * @param options - Query of the read.
   * @param options.params - Target id and the MELCloud table naming
   * its level.
   * @returns The settings, or a typed failure.
   */
  public async getHolidayMode({
    params,
  }: {
    params: ClassicSettingsParams
  }): Promise<Result<ClassicHolidayModeData>> {
    return this.safeRequest<ClassicHolidayModeData>(
      'get',
      '/HolidayMode/GetSettings',
      { params },
    )
  }

  /**
   * Read one hour of the temperature report of an ATW device from
   * `/Report/GetHourlyTemperature`.
   * @param options - Body of the read.
   * @param options.postData - The device and the hour to read.
   * @param options.postData.device - Device id.
   * @param options.postData.hour - Hour of today to read.
   * @returns The report data, or a typed failure.
   */
  public async getHourlyTemperatures({
    postData,
  }: {
    postData: { device: number; hour: Hour }
  }): Promise<Result<ClassicReportData>> {
    return this.safeRequest<ClassicReportData>(
      'post',
      '/Report/GetHourlyTemperature',
      { ...READ_OVER_POST, data: postData },
    )
  }

  /**
   * Read the internal temperatures of an ATW device over a date range,
   * from `/Report/GetInternalTemperatures2`.
   * @param options - Body of the read.
   * @param options.postData - Device id, ISO date range and optional
   * rolling `Duration`.
   * @returns The report data, or a typed failure.
   */
  public async getInternalTemperatures({
    postData,
  }: {
    postData: ClassicReportPostData
  }): Promise<Result<ClassicReportData>> {
    return this.safeRequest<ClassicReportData>(
      'post',
      '/Report/GetInternalTemperatures2',
      { ...READ_OVER_POST, data: postData },
    )
  }

  /**
   * Read the operation-mode breakdown of a device over a date range,
   * from `/Report/GetOperationModeLog2`.
   * @param options - Body of the read.
   * @param options.postData - Device id, ISO date range and optional
   * rolling `Duration`.
   * @returns One `{ Key, Value }` entry per mode, or a typed failure.
   */
  public async getOperationModes({
    postData,
  }: {
    postData: ClassicReportPostData
  }): Promise<Result<ClassicOperationModeLogData>> {
    return this.safeRequest<ClassicOperationModeLogData>(
      'post',
      '/Report/GetOperationModeLog2',
      { ...READ_OVER_POST, data: postData },
    )
  }

  /**
   * Read one hour of Wi-Fi signal strength for one or several devices
   * from `/Report/GetSignalStrength`.
   * @param options - Body of the read.
   * @param options.postData - The devices and the hour to read.
   * @param options.postData.devices - Device id, or ids.
   * @param options.postData.hour - Hour of today to read.
   * @returns The report data, or a typed failure.
   */
  public async getSignal({
    postData,
  }: {
    postData: { devices: number | number[]; hour: Hour }
  }): Promise<Result<ClassicReportData>> {
    return this.safeRequest<ClassicReportData>(
      'post',
      '/Report/GetSignalStrength',
      { ...READ_OVER_POST, data: postData },
    )
  }

  /**
   * Read the temperature log of a device over a date range, from
   * `/Report/GetTemperatureLog2`.
   * @param options - Body of the read.
   * @param options.postData - Device id, ISO date range, optional
   * rolling `Duration` and optional `Location` selector.
   * @returns The report data, or a typed failure.
   */
  public async getTemperatures({
    postData,
  }: {
    postData: ClassicTemperatureLogPostData
  }): Promise<Result<ClassicReportData>> {
    return this.safeRequest<ClassicReportData>(
      'post',
      '/Report/GetTemperatureLog2',
      { ...READ_OVER_POST, data: postData },
    )
  }

  /**
   * Read the dashboard tiles of the given devices from `/Tile/Get2`.
   * Selecting one of them adds its full device data to the answer.
   * @param options - Body of the read.
   * @param options.postData - Device ids, plus the building and device
   * to select, if any.
   * @returns The tiles, or a typed failure.
   */
  public async getTiles({
    postData,
  }: {
    postData: ClassicTilesPostData
  }): Promise<Result<ClassicTilesData>> {
    return this.safeRequest<ClassicTilesData>('post', '/Tile/Get2', {
      ...READ_OVER_POST,
      data: postData,
    })
  }

  /**
   * Read the live device data for a single device.
   * @template T - Device type of the target, named by the caller: it
   * narrows the payload type, and nothing checks it at runtime.
   * @param options - Query of the read.
   * @param options.params - `buildingId` + `id` of the target device.
   * @returns The device-type-discriminated data payload.
   */
  public async getValues<T extends ClassicDeviceType>({
    params,
  }: {
    params: ClassicGetDeviceDataParams
  }): Promise<Result<ClassicGetDeviceData<T>>> {
    return this.safeRequest<ClassicGetDeviceData<T>>('get', '/Device/Get', {
      params,
    })
  }

  /**
   * Whether a Classic session context key has been issued.
   * @returns `true` once authenticated.
   */
  public isAuthenticated(): boolean {
    return this.contextKey !== ''
  }

  /**
   * Update frost protection settings for a zone.
   *
   * The response is discriminated: on success returns
   * {@link ClassicSuccessData} (`Success: true`); on partial/total failure
   * returns {@link ClassicFailureData} with `AttributeErrors` describing the
   * rejected fields. Callers should branch on `Success` before reading
   * the remaining fields.
   * @param options - Body of the update.
   * @param options.postData - Zone identifier + new temperature bounds.
   * @returns The success or failure payload.
   */
  public async updateFrostProtection({
    postData,
  }: {
    postData: ClassicFrostProtectionPostData
  }): Promise<ClassicFailureData | ClassicSuccessData> {
    return this.requestData('post', '/FrostProtection/Update', {
      data: postData,
    })
  }

  /**
   * Apply an ATA group state update across every device in a building
   * zone. Same success/failure shape as {@link updateFrostProtection}.
   * @param options - Body of the update.
   * @param options.postData - Group target + state fields to apply.
   * @returns The success or failure payload.
   */
  public async updateGroupState({
    postData,
  }: {
    postData: ClassicSetGroupPostData
  }): Promise<ClassicFailureData | ClassicSuccessData> {
    return this.requestData('post', '/Group/SetAta', { data: postData })
  }

  /**
   * Update holiday-mode settings for a zone. Same shape discrimination
   * as {@link updateFrostProtection}.
   * @param options - Body of the update.
   * @param options.postData - Zone identifier + holiday-mode fields.
   * @returns The success or failure payload.
   */
  public async updateHolidayMode({
    postData,
  }: {
    postData: ClassicHolidayModePostData
  }): Promise<ClassicFailureData | ClassicSuccessData> {
    return this.requestData('post', '/HolidayMode/Update', { data: postData })
  }

  /**
   * Update the user's language on the server if it differs from the current
   * locale.
   * @param language - The language code to set.
   */
  public async updateLanguage(language: string): Promise<void> {
    if (language === this.#language) {
      return
    }
    const { data: hasLanguageChanged } = await this.request<boolean>(
      'post',
      '/User/UpdateLanguage',
      { data: { language: this.#getLanguageCode(language) } },
    )
    if (hasLanguageChanged) {
      this.#language = language
    }
  }

  /**
   * Toggle power on one or more devices via `/Device/Power`.
   * @param options - Body of the command.
   * @param options.postData - `DeviceIds` array + target `Power` state.
   * @returns The server-echoed power state.
   */
  public async updatePower({
    postData,
  }: {
    postData: ClassicSetPowerPostData
  }): Promise<boolean> {
    return this.requestData('post', '/Device/Power', { data: postData })
  }

  /**
   * Send a set-device payload to `/Device/SetAta`, `/Device/SetAtw`
   * or `/Device/SetErv` depending on `type`.
   * @template T - Device type of the target: it selects the endpoint
   * and the shapes of the body and of the answer.
   * @param options - Body of the write and its routing.
   * @param options.postData - Discriminated set-device payload.
   * @param options.type - Device type selecting the target endpoint.
   * @returns The server response, narrowed by `DeviceType`.
   */
  public async updateValues<T extends ClassicDeviceType>({
    postData,
    type,
  }: {
    postData: ClassicSetDevicePostData<T>
    type: T
  }): Promise<ClassicSetDeviceData<T>> {
    return this.requestData('post', `/Device/Set${deviceTypeNames[type]}`, {
      data: postData,
    })
  }

  protected override clearPersistedSession(): void {
    this.contextKey = ''
    this.expiry = ''
  }

  protected override clearRegistry(): void {
    this.#registry.syncDevices([])
    this.#registry.syncAreas([])
    this.#registry.syncFloors([])
    this.#registry.syncBuildings([])
  }

  protected override async doAuthenticate({
    password,
    username,
  }: LoginCredentials): Promise<void> {
    const {
      ErrorId: errorId,
      LoginData: loginData,
      LoginMinutes: loginMinutes,
    } = await this.login({
      postData: {
        AppVersion: APP_VERSION,
        Email: username,
        Language: this.#getLanguageCode(),
        Password: password,
        Persist: true,
      },
    })
    if (loginData === null) {
      // ErrorId 6 is MELCloud's login throttle (LoginStatus 6, high
      // LoginAttempts): the credentials may be perfectly valid — asking
      // the user to re-log would keep the lockout alive. The lockout it
      // still has to run is in LoginMinutes, counting down between
      // attempts; a non-positive value is one of the sentinels the
      // endpoint sends when it announces no window at all.
      throw errorId === LOGIN_THROTTLE_ERROR_ID
        ? new AuthenticationThrottledError(
            'MELCloud is temporarily blocking sign-ins (too many attempts)',
            {
              retryAfter:
                typeof loginMinutes === 'number' && loginMinutes > 0
                  ? Temporal.Duration.from({ minutes: loginMinutes })
                  : null,
            },
          )
        : new AuthenticationError(describeRefusal(errorId))
    }
    // Wholesale session replacement (the `doAuthenticate` contract):
    // wipe before storing so no artifact of a previous session
    // survives; `authenticate` persists the accepted credentials after
    // this hook returns.
    this.clearPersistedSession()
    this.contextKey = loginData.ContextKey
    this.expiry = loginData.Expiry
  }

  protected override async enforceRegistrySync(): Promise<void> {
    await this.#syncCycle()
  }

  protected getAuthHeaders(): Record<string, string> {
    return this.contextKey === '' ? {} : { 'X-MitsContextKey': this.contextKey }
  }

  // Expiry is deliberately not checked here: the probe's own request
  // pipeline refreshes an expired session from stored credentials
  // (see `reuseSucceeded`), so any persisted key is worth probing.
  protected override hasPersistedSession(): boolean {
    return this.contextKey !== ''
  }

  /**
   * Low-level POST to `/Login/ClientLogin3` — internal to the
   * authentication flow: {@link authenticate} is the cross-dialect
   * entry, adding credential fallback, persistence of the resulting
   * `contextKey`/`expiry`, and the automatic 401 retry.
   * @param options - Body of the sign-in.
   * @param options.postData - Login credentials + app version + language.
   * @returns The raw login payload, Zod-validated.
   */
  protected async login({
    postData,
  }: {
    postData: ClassicLoginPostData
  }): Promise<ClassicLoginData> {
    const { data } = await this.dispatch<ClassicLoginData>(
      'post',
      '/Login/ClientLogin3',
      { data: postData },
    )
    return parseOrThrow(ClassicLoginDataSchema, data, 'ClientLogin3')
  }

  /**
   * Classic considers a session in need of refresh when the
   * `contextKey` is missing **or** its expiry timestamp is within
   * {@link SESSION_REFRESH_AHEAD_MS} of now. The forward window lets
   * the shared `BaseAPI.ensureSession` template renew the session
   * pre-emptively, keeping re-login latency off the request's
   * critical path.
   * @returns `true` when a refresh should run before the next request.
   */
  protected override needsSessionRefresh(): boolean {
    return (
      this.contextKey === '' ||
      isSessionExpired(this.expiry, SESSION_REFRESH_AHEAD_MS, this.#timezone)
    )
  }

  /**
   * Classic session refresh = best-effort `resumeSession`. The
   * `contextKey → login → refetch` flow is the only path available
   * (no refresh-token equivalent on the Classic API); `resumeSession`
   * logs + swallows on failure so the triggering request can still
   * attempt its own 401 retry path.
   */
  protected override async performSessionRefresh(): Promise<void> {
    await this.resumeSession()
  }

  /**
   * Reactive-401 refresh for Classic: no token-refresh shortcut exists
   * on this API, so the only recovery path is a best-effort
   * {@link resumeSession} from persisted credentials. On success the
   * shared {@link AuthRetryPolicy} replays the original request.
   *
   * Unlike Home, this hook does NOT clear the persisted session first:
   * a Classic `401` does not name the context key. MELCloud answers
   * `401` to a zone-level `GetSettings` on a shared building while the
   * same key keeps serving `/User/ListDevices`, so clearing here would
   * destroy a working session over one endpoint's authorization
   * verdict. That leaves a live-but-rejected key standing while the
   * re-sign-in runs, which is exactly why `resumeSession` judges by
   * the sign-in round-trip and not by the session: were it to answer
   * `true` on the strength of the surviving key, the replay would
   * re-send the credential MELCloud had just refused.
   * @returns `true` when the re-sign-in was accepted.
   */
  protected override async reauthenticate(): Promise<boolean> {
    return this.resumeSession()
  }

  /**
   * Classic's request pipeline is auth-self-healing: the reuse probe's
   * `fetch()` arriving with a stale `contextKey` 401s, triggers
   * retry-auth via stored credentials, and succeeds on the second try —
   * one round-trip covers both "valid session" and "expired session,
   * re-auth from stored creds". Success is therefore judged by the
   * credential alone: a transiently-failed probe with a valid
   * `contextKey` stays authenticated and lets the auto-sync heal the
   * registry, instead of paying a full re-login on a boot-time blip.
   * @returns `true` when the probe left an authenticated session.
   */
  protected override reuseSucceeded(): boolean {
    return this.isAuthenticated()
  }

  // The registry refresh both entry points share. It carries the
  // sync notification, so a failed refresh never announces a completed
  // sync — consumers would rewrite stale values as if they were fresh.
  @syncDevices()
  async #syncCycle(): Promise<ClassicBuildingWithStructure[]> {
    return this.runSyncCycle(async () => this.#fetch())
  }

  async #fetch(): Promise<ClassicBuildingWithStructure[]> {
    const data = await this.#list()
    this.#registry.syncBuildings(data)
    this.#registry.syncFloors(
      data.flatMap(({ Structure: { Floors: floors } }) => floors),
    )
    this.#registry.syncAreas([...collectAreas(data)])
    const events = this.#registry.syncDevices([...collectDevices(data)])
    for (const event of events) {
      this.#reportCommunication(event)
    }
    return data
  }

  async #getErrorLog(
    deviceIds: number[],
    fromDate: Temporal.PlainDate,
    toDate: Temporal.PlainDate,
  ): Promise<Result<ClassicErrorLogData[]>> {
    const result = await this.getErrorEntries({
      postData: {
        DeviceIDs: deviceIds,
        FromDate: fromDate.toString(),
        ToDate: toDate.toString(),
      },
    })
    if (!result.ok) {
      return result
    }
    const data = result.value
    if ('AttributeErrors' in data) {
      // Domain-level failure (server rejected the query) surfaces as a
      // synthetic `validation` variant — the call itself succeeded at
      // transport, but the payload is unusable.
      const issue = formatErrors(data.AttributeErrors)
      return err({ cause: new Error(issue), issue, kind: 'validation' })
    }
    return ok(data)
  }

  #getLanguageCode(language: string = this.#language): ClassicLanguage {
    return isLanguage(language) ? ClassicLanguage[language] : ClassicLanguage.en
  }

  /**
   * Fetches the raw `ListDevices` payload (validated against the
   * envelope schema) without touching the registry — internal to the
   * fetch cycle: `fetch()` is the public heartbeat on both dialects.
   *
   * Devices this SDK does not model are dropped HERE rather than
   * rejected by the schema: this listing is the BULK sync, so one
   * unmodelled entry would otherwise invalidate every sibling — and the
   * enforced post-auth sync would turn that into "cannot sign in". The
   * per-device merge that follows a read or write response is a
   * different mechanism and untouched by this filter. The registry
   * depends on what survives: it builds a model per entry with no
   * runtime guard of its own.
   *
   * The drops are reported as ONE aggregated `error` line per cycle,
   * bounded by the cycle rather than by the listing's size:
   * `/User/ListDevices` runs on every sync, so a line per entry would
   * storm the host's logger exactly when a wire regression takes the
   * whole payload down and the report most needs to stay readable. A
   * device the account owns has left the registry, and the consumer
   * degrades it to a warning over frozen values without being told why
   * — the ids named in the line are what makes it actionable.
   * @returns The full building hierarchy.
   */
  async #list(): Promise<ClassicBuildingWithStructure[]> {
    const data = await this.requestData<ClassicBuildingWithStructure[]>(
      'get',
      '/User/ListDevices',
    )
    // Zod validates the envelope; the per-device-type payload
    // (Ata/Atw/Erv) keeps its compile-time contract. The schema's
    // inferred type is a strict subset, so it runs as a side-effect
    // check rather than through `requestData`'s schema option (which
    // would substitute the narrower inferred type).
    parseOrThrow(ClassicBuildingListSchema, data, 'ListDevices')
    const dropped: ClassicDroppedDevice[] = []
    let total = 0
    const shouldKeep = (device: unknown): boolean => {
      total += 1
      const drop = inspectClassicListingEntry(device)
      if (drop === null) {
        return true
      }
      dropped.push(drop)
      return false
    }
    const listing = data.map((building) => ({
      ...building,
      Structure: {
        ...building.Structure,
        Areas: building.Structure.Areas.map((area) =>
          withModelledDevices(area, shouldKeep),
        ),
        Devices: building.Structure.Devices.filter((device) =>
          shouldKeep(device),
        ),
        Floors: building.Structure.Floors.map((floor) => ({
          ...withModelledDevices(floor, shouldKeep),
          Areas: floor.Areas.map((area) =>
            withModelledDevices(area, shouldKeep),
          ),
        })),
      },
    }))
    if (dropped.length > 0) {
      this.logger.error(
        `Dropped ${String(dropped.length)} of ${String(total)} /User/ListDevices entries: ${dropped
          .map((entry) => describeDroppedDevice(entry))
          .join(', ')}`,
      )
    }
    return listing
  }

  // Edge-triggered: one line, an error, on the first listing that
  // stamps a unit's last communication past the stale window — the
  // predicate the facade's `isAvailable` flips on, so a diagnostic
  // report can DATE a greyed tile, and a host that starts over a silent
  // unit says so at its first sync — and one when the listing stamps it
  // fresh again. The stamp is quoted as the wire gave it, building-local
  // wall clock, and no duration is claimed beside it: judged against a
  // UTC clock, a building west of UTC reads a day of silence after
  // thirteen to twenty-three hours of it. The year-one stamp is
  // MELCloud's marker for "never happened", worded rather than dated.
  // A stamp that cannot be read reads as heard from, like every stamp
  // the predicate cannot judge, so it ends a silent unit's episode: the
  // line then says the listing carries no date, never that the unit
  // "communicates again" at a date nobody can read.
  #reportCommunication({ transition, unit }: ClassicCommunicationEvent): void {
    const subject = describeUnit(unit)
    const { kind, lastTimestamp } = transition
    if (kind === 'resumed') {
      this.logger.log(
        readCommunicationSilence(lastTimestamp) === null
          ? `${subject}: MELCloud's listing gives no readable date for its last communication (${JSON.stringify(lastTimestamp)}); it reads available`
          : `${subject} communicates with MELCloud again, last at ${lastTimestamp} (building time); it reads available`,
      )
      return
    }
    this.logger.error(
      isUninitializedWireDate(lastTimestamp)
        ? `${subject} has never communicated with MELCloud; it reads unavailable`
        : `${subject} has not communicated with MELCloud since ${lastTimestamp} (building time); it reads unavailable`,
    )
  }
}
