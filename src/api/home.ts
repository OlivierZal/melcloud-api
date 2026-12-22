import { FailureStreaks, formatDurationHuman } from '@olivierzal/api-core'
import { SESSION_REFRESH_AHEAD_MS } from '@olivierzal/api-core/time-units'

import type { HomeDevice } from '../entities/home-device.ts'
import { type HomeAtwZoneMode, HomeDeviceType } from '../constants.ts'
import { fetchDevices, setting, syncDevices } from '../decorators/index.ts'
import {
  formatHomeDisconnections,
  parseHomeDisconnections,
  toUtcInstantString,
} from '../entities/home-disconnections.ts'
import {
  type HomeConnectivityEvent,
  type TypedHomeDeviceData,
  HomeRegistry,
} from '../entities/home-registry.ts'
import { STALE_DISCONNECTION_HOURS } from '../entities/types.ts'
import {
  AuthenticationThrottledError,
  EntityNotFoundError,
} from '../errors/index.ts'
import { HttpStatus, isHttpError } from '../http/index.ts'
import { isSessionExpired } from '../resilience/index.ts'
import { Temporal } from '../temporal.ts'
import {
  type HomeAtwValues,
  type HomeBuilding,
  type HomeContext,
  type HomeDeviceValues,
  type HomeEnergyData,
  type HomeEnergyReportData,
  type HomeErrorLogEntry,
  type HomeFrostProtectionPostData,
  type HomeHolidayModePostData,
  type HomeOverheatProtectionPostData,
  type HomeReportData,
  type HomeTokenResponse,
  type HomeUser,
  type HomeUserContext,
  type LoginCredentials,
  type Result,
  err,
  ok,
} from '../types/index.ts'
import {
  collectDroppedHomeUnits,
  describeRefusedPaths,
  HomeContextSchema,
  HomeEnergyDataSchema,
  HomeEnergyReportDataSchema,
  HomeErrorLogEntryListSchema,
  HomeReportDataSchema,
  HomeResilientContextSchema,
  HomeUserContextSchema,
  parseOrThrow,
} from '../validation/index.ts'
import type { HomeAPIAdapter, HomeAPIConfig } from './home-types.ts'
import { BaseAPI } from './base.ts'
import {
  type RequestLimits,
  type TokenRenewal,
  performTokenAuth,
  refreshAccessToken,
} from './token-auth.ts'

const API_BASE_URL = 'https://mobile.bff.melcloudhome.com'
const ATA_UNIT_PATH = '/monitor/ataunit'
const ATW_UNIT_PATH = '/monitor/atwunit'
const CONTEXT_PATH = '/context'
// The strict-parse drift's streak subject, distinct from the request's.
const CONTEXT_DRIFT_SUBJECT = 'GET /context (strict)'
// How long the token endpoint is left alone after a renewal it gave no
// verdict on: the pause it asked for, two hours at most (the core's cap
// on a throttled sign-in), and when it named none, the minute the core
// waits after a sign-in that failed the same way.
const RENEWAL_BACKOFF = Temporal.Duration.from({ minutes: 1 })
const RENEWAL_BACKOFF_CAP = Temporal.Duration.from({ hours: 2 })

const toRenewalPause = (
  retryAfter: Temporal.Duration | null,
): Temporal.Duration => {
  if (retryAfter === null) {
    return RENEWAL_BACKOFF
  }
  return Temporal.Duration.compare(retryAfter, RENEWAL_BACKOFF_CAP) > 0
    ? RENEWAL_BACKOFF_CAP
    : retryAfter
}
// The stale window as the connectivity lines spell it, from the one
// constant the facade's `isAvailable` reads.
const STALE_WINDOW = `${String(STALE_DISCONNECTION_HOURS)} h`

// A unit is named by TYPE and ID only, on every line: the display name
// is user-entered personal data and never reaches a log.
const UNIT_TYPE_LABELS = {
  airToAir: 'ATA',
  airToWater: 'ATW',
} satisfies Record<HomeDeviceType, string>

const describeUnit = (type: HomeDeviceType, id: string | null): string =>
  `${UNIT_TYPE_LABELS[type]} unit ${id ?? 'unknown'}`

// The age of a disconnection streak as the closing line spells it —
// `26 h 12 min`, `12 min`, `under a minute` — truncated, since a
// reconnection is only ever read at sync granularity.
const formatStreakAge = (since: Temporal.PlainDateTime): string => {
  const { hours, minutes } = Temporal.Now.plainDateTimeISO('UTC').since(since, {
    largestUnit: 'hours',
    roundingMode: 'trunc',
    smallestUnit: 'minutes',
  })
  if (hours > 0) {
    return `${String(hours)} h ${String(minutes)} min`
  }
  return minutes > 0 ? `${String(minutes)} min` : 'under a minute'
}

const FROST_PROTECTION_PATH = '/monitor/protection/frost'
const HOLIDAY_MODE_PATH = '/monitor/holidaymode'
const OVERHEAT_PROTECTION_PATH = '/monitor/protection/overheat'

/**
 * Wire-facing ATW payload: zone modes lowered to the camelCase form the
 * PUT endpoint accepts.
 */
type HomeAtwWireValues = Omit<
  HomeAtwValues,
  'operationModeZone1' | 'operationModeZone2'
> & {
  readonly operationModeZone1?: string | null
  readonly operationModeZone2?: string | null
}

// The BFF reports zone modes in PascalCase but its PUT endpoint only
// accepts them in camelCase (a PascalCase value earns a bare 400) —
// live-probed against /monitor/atwunit.
const wireZoneModes: Record<HomeAtwZoneMode, string> = {
  curve: 'heatCurve',
  flow: 'heatFlowTemperature',
  flow_cool: 'coolFlowTemperature',
  room: 'heatRoomTemperature',
  room_cool: 'coolRoomTemperature',
}

// Only string values are lowered: an explicit null (clear) passes through
// untouched, and a present-but-undefined key (reachable from plain JS)
// keeps the absent-key semantics JSON serialization gives it.
// Plain-JS callers can bypass the union type; an unknown mode must fail
// loudly here rather than serialize as `undefined` and silently no-op.
const toWireZoneMode = (mode: HomeAtwZoneMode): string => {
  if (!Object.hasOwn(wireZoneModes, mode)) {
    throw new TypeError(`Unknown ATW zone mode: ${mode}`)
  }
  return wireZoneModes[mode]
}

const toAtwWireValues = (values: HomeAtwValues): HomeAtwWireValues => ({
  ...values,
  ...(typeof values.operationModeZone1 === 'string' && {
    operationModeZone1: toWireZoneMode(values.operationModeZone1),
  }),
  ...(typeof values.operationModeZone2 === 'string' && {
    operationModeZone2: toWireZoneMode(values.operationModeZone2),
  }),
})
/**
 * Flatten a building's ATA + ATW units into typed registry entries,
 * tagging each with the caller-supplied ownership origin.
 * @param building - Source building from `/context`.
 * @param isOwner - `true` for a `buildings` entry, `false` for a guest one.
 * @returns Typed device entries ready for {@link HomeRegistry.syncDevices}.
 */
const toTypedDevices = (
  building: HomeBuilding,
  isOwner: boolean,
): TypedHomeDeviceData[] => {
  const buildingRef = { id: building.id, name: building.name }
  return [
    ...building.airToAirUnits.map((device) => ({
      building: buildingRef,
      device,
      isOwner,
      type: HomeDeviceType.Ata,
    })),
    ...building.airToWaterUnits.map((device) => ({
      building: buildingRef,
      device,
      isOwner,
      type: HomeDeviceType.Atw,
    })),
  ]
}

/**
 * Collapse the flat entry list to ONE entry per unit id, the LAST entry
 * winning. MELCloud may list a unit under both `buildings` and
 * `guestBuildings`; the caller orders the guest entries first, so the
 * owned entry is the one kept and the unit keeps its owned tag — that
 * order is load-bearing, never "just drop repeats". Until 59.3.1 both
 * entries reached the registry and the unit was synced twice per cycle,
 * which doubled every per-sync count — the `reconnected` line's
 * disconnected sync count read passes, not cycles (#1804, 2026-10-09).
 * A `Map` keeps a key's FIRST position and its LAST value, so the
 * result stays in payload order while the owned payload wins.
 * @param entries - Typed device entries, guest ones first.
 * @returns One entry per unit id, in first-appearance order.
 */
const collapseByUnitId = (
  entries: TypedHomeDeviceData[],
): TypedHomeDeviceData[] => {
  const byId = new Map(
    entries.map((entry): [string, TypedHomeDeviceData] => [
      entry.device.id,
      entry,
    ]),
  )
  return byId.values().toArray()
}
const DEFAULT_SYNC_INTERVAL_MINUTES = 1

const parseUser = (data: HomeUserContext): HomeUser => ({
  email: data.email,
  firstName: data.firstname,
  lastName: data.lastname,
  sub: data.id,
})

// Anchor on UTC so the host's local timezone cannot shift the
// formatted output: `offset: 'use'` keeps offset-bearing inputs
// (e.g. `'2026-03-01T10:00:00Z'`) at their absolute instant while
// offset-less inputs (e.g. `'2026-03-01'`) adopt UTC wall time.
const parseUTCPlainDateTime = (iso: string): Temporal.PlainDateTime =>
  Temporal.ZonedDateTime.from(`${iso}[UTC]`, {
    offset: 'use',
  }).toPlainDateTime()

// The `/report/v1/*` endpoints expect .NET-style ISO with 7 subsecond
// zeros (e.g. `2026-04-19T00:00:00.0000000Z`): anything shorter is
// silently truncated to an empty window by the BFF. They read a
// zoneless bound as the unit's OWN wall clock (live-probed 2026-11-21,
// on the energy report and on the three temperature ones: a zoneless
// UTC bound came back shifted by the unit's offset, its newest hours
// never asked for). The trailing `Z` pins the instant.
const toReportInstant = (iso: string): string =>
  `${parseUTCPlainDateTime(iso)
    .round({ roundingMode: 'trunc', smallestUnit: 'second' })
    .toString({ fractionalSecondDigits: 7 })}Z`

// `/telemetry/telemetry/{energy,actual}` expect `YYYY-MM-DD HH:MM` with a
// space and no seconds. Seconds or an ISO `T` separator produce an empty
// payload rather than an error.
const toTelemetryDate = (iso: string): string =>
  parseUTCPlainDateTime(iso)
    .toString({ smallestUnit: 'minute' })
    .replace('T', ' ')

/**
 * MELCloud Home API client using the mobile BFF at
 * `mobile.bff.melcloudhome.com` with Bearer-token authentication.
 *
 * Authenticates via a headless OIDC flow:
 *   PAR → IdentityServer → AWS Cognito → token exchange.
 *
 * Access and refresh tokens are persisted through the SettingManager
 * (analogous to the Classic API's `contextKey`).
 *
 * Uses a private constructor — create instances via {@link HomeAPI.create}.
 * @category API Clients
 */
export class HomeAPI extends BaseAPI implements HomeAPIAdapter {
  /**
   * Latest `/context` payload from the BFF, or `null` before the
   * first successful call. Populated by {@link authenticate} and
   * {@link fetch}; cleared on session invalidation.
   * @returns The cached context, or `null`.
   */
  public get context(): HomeContext | null {
    return this.#context
  }

  /**
   * BCP-47 locale supplied via {@link HomeAPIConfig.locale}, or
   * `undefined` to fall back to the runtime locale. Drives chart label
   * formatting in the device facades.
   * @returns The configured BCP-47 locale tag, or `undefined`.
   */
  public get locale(): string | undefined {
    return this.#locale
  }

  /**
   * In-memory device registry populated by {@link fetch}.
   * @returns The registry instance.
   */
  public get registry(): HomeRegistry {
    return this.#registry
  }

  /**
   * IANA timezone supplied via {@link HomeAPIConfig.timezone}, or
   * `undefined`: the caller's clock. It anchors chart windows and label
   * rendering in the device facades (UTC when unset) and is the clock a
   * holiday-mode window is given and read back on (the host's zone when
   * unset). Nothing on the wire is read with it, each endpoint family
   * having a clock of its own.
   * @returns The configured IANA timezone identifier, or `undefined`.
   */
  public get timezone(): string | undefined {
    return this.#timezone
  }

  /**
   * Currently authenticated user, derived from the most recent
   * `/context` response. `null` when unauthenticated — and also when
   * the signed-in account has no home, which answers `404` and so
   * carries no identity to derive.
   * @returns The user, or `null`.
   */
  public get user(): HomeUser | null {
    return this.#user
  }

  #context: HomeContext | null = null

  // The `/context` drift, one event while it lasts (see `#fetchContext`).
  readonly #driftStreaks = new FailureStreaks()

  // A `404` on `/context` is how the BFF answers an account that has no
  // MELCloud Home home: the token was accepted (a rejected one answers
  // `401`), so the session is valid and simply has nothing to describe.
  // Kept distinct from "not signed in" because the two demand opposite
  // handling — retrying a sign-in can never conjure a home, and looping
  // on it burns the login backoff and reports a session lost that never
  // was.
  #hasNoHome = false

  readonly #locale: string | undefined

  readonly #registry = new HomeRegistry()

  readonly #timezone: string | undefined

  #user: HomeUser | null = null

  @setting
  private accessor accessToken = ''

  // Since when each unit that reads disconnected has (`''` when none
  // does). Stored because the listing dates nothing: a client that
  // started over would count the wait again, and a unit cut off for a
  // week would read available all through it, dated from that start.
  @setting
  private accessor disconnections = ''

  @setting
  private accessor refreshToken = ''

  // Until when the token endpoint is left alone after a renewal it gave
  // no verdict on, in epoch milliseconds (`''` when it is not). Stored
  // with the session, so that a host whose client lives one request
  // honours it too.
  @setting
  private accessor renewalBackoffUntil = ''

  // The OIDC flow drives `fetch` itself, beside the transport: each of
  // its requests takes the transport's limit and this client's abort.
  get #authLimits(): RequestLimits {
    return { abortSignal: this.abortSignal, timeoutMs: this.timeoutMs }
  }

  private constructor(config: HomeAPIConfig = {}) {
    const {
      baseURL = API_BASE_URL,
      locale,
      password,
      timezone,
      username,
    } = config
    super(config, {
      defaultSyncIntervalMinutes: DEFAULT_SYNC_INTERVAL_MINUTES,
      httpConfig: { baseURL },
      logLabel: '[Home]',
    })
    this.#locale = locale
    this.#timezone = timezone
    this.applyCredentials(username, password)
  }

  /**
   * Create and initialize a MELCloud Home API instance.
   *
   * Delegates post-construction setup to {@link BaseAPI.initialize}
   * so the #1281-class invariant is enforced uniformly: the reuse
   * path and the fresh-auth path go through one template and neither
   * can skip the listing (the "no credentials" path has nothing to
   * list). It does not promise that the listing was READ: over a
   * session the server accepts, a listing that failed leaves the
   * instance signed in over an empty registry, the failure is logged,
   * and the next sync reads it again.
   * @param config - Optional configuration.
   * @returns The initialized HomeAPI instance.
   */
  public static async create(config?: HomeAPIConfig): Promise<HomeAPI> {
    const api = new HomeAPI(config)
    await api.start(config?.shouldResumeSessionInBackground === true)
    return api
  }

  /**
   * Batch frost-protection write for a set of devices (grouped by type in
   * `postData.units`), then refresh `/context`. One request scopes to a
   * single account's devices.
   * @param postData - Bounds, on/off flag, and target device ids.
   */
  @fetchDevices({
    when: 'after',
    refresh: async (self: HomeAPI) => self.syncRegistry(),
  })
  public async updateFrostProtection(
    postData: HomeFrostProtectionPostData,
  ): Promise<void> {
    await this.requestData('post', FROST_PROTECTION_PATH, { data: postData })
  }

  /**
   * Batch holiday-mode write for a set of devices (grouped by type in
   * `postData.units`), then refresh `/context`. Mirror of
   * {@link updateFrostProtection}; only the window fields and path differ.
   * @param postData - Window bounds, on/off flag, and target device ids.
   */
  @fetchDevices({
    when: 'after',
    refresh: async (self: HomeAPI) => self.syncRegistry(),
  })
  public async updateHolidayMode(
    postData: HomeHolidayModePostData,
  ): Promise<void> {
    await this.requestData('post', HOLIDAY_MODE_PATH, { data: postData })
  }

  /**
   * Batch overheat-protection write for a set of ATA devices, then
   * refresh `/context`. Mirror of {@link updateFrostProtection}; the
   * feature is ATA-only (live-captured 2026-07-27: the official app
   * posts `units.ATA` exclusively).
   * @param postData - Bounds, on/off flag, and target ATA device ids.
   */
  @fetchDevices({
    when: 'after',
    refresh: async (self: HomeAPI) => self.syncRegistry(),
  })
  public async updateOverheatProtection(
    postData: HomeOverheatProtectionPostData,
  ): Promise<void> {
    await this.requestData('post', OVERHEAT_PROTECTION_PATH, { data: postData })
  }

  /**
   * Fetch all buildings (owned + guest), sync the device registry,
   * and schedule the next auto-sync — the same heartbeat contract as
   * the Classic `fetch()`.
   * @returns All buildings or an empty array on failure.
   */
  public override async fetch(): Promise<HomeBuilding[]> {
    return this.runBestEffortSyncCycle(async () => this.#syncCycle())
  }

  /**
   * Fetch energy telemetry for an air-to-air unit: its one measure, the
   * cumulative consumption counter, in watt-hours. The endpoint serves
   * `Hour` and `Day` buckets and nothing finer or coarser since
   * 2026-11-20 (`Minute`, `Week` and `Month` answer `400`), and a
   * response runs from `from` for a span of its own, 24 buckets at
   * `Hour` and 31 days at `Day`, whatever `to` says (live-probed
   * 2026-11-21): a longer window is the caller's to chunk, and what a
   * response carries past `to` the caller's to drop — the facades do
   * both. An air-to-water unit has no telemetry energy any more, see
   * {@link getAtwEnergy}. Returns a {@link Result} so callers can
   * branch on the failure class (`validation` for shape drift, `server`
   * for 4xx/5xx, `unauthorized` for token rejection, `rate-limited`,
   * `network`).
   * @param id - Device id.
   * @param params - Query window.
   * @param params.from - ISO start timestamp, on a bucket boundary: a
   * start inside a bucket does not answer that bucket whole.
   * @param params.interval - Bucket grain (`Hour` or `Day`).
   * @param params.to - ISO end timestamp. Sent, and not applied by the
   * wire.
   * @returns Success with the telemetry bundle, or a typed failure.
   */
  public async getAtaEnergy(
    id: string,
    params: { from: string; interval: string; to: string },
  ): Promise<Result<HomeEnergyData>> {
    return this.safeRequest('get', `/telemetry/telemetry/energy/${id}`, {
      params: {
        from: toTelemetryDate(params.from),
        interval: params.interval,
        measure: 'cumulative_energy_consumed_since_last_upload',
        to: toTelemetryDate(params.to),
      },
      schema: HomeEnergyDataSchema,
    })
  }

  /**
   * Fetch the combined-energy report of an air-to-water unit: consumed
   * and produced energy in kWh, the source the MELCloud Home apps read
   * themselves. `Daily` answers hour buckets, `Weekly` and `Monthly`
   * day buckets, each labelled on the unit's own wall clock; the hour
   * in progress is there and grows. A window longer than one period —
   * a day, seven days, a month — comes back with a repeated point at
   * each period boundary, counted in the report's own totals
   * (live-probed 2026-11-21), so the facades ask one period at a time.
   * Same {@link Result} contract as {@link getAtaEnergy}.
   * @param id - Device id.
   * @param params - Query window.
   * @param params.from - ISO start timestamp (inclusive).
   * @param params.period - Report period (`Daily`, `Weekly` or
   * `Monthly`).
   * @param params.to - ISO end timestamp (exclusive).
   * @returns Success with the reports (one per request), or a typed
   * failure.
   */
  public async getAtwEnergy(
    id: string,
    params: { from: string; period: string; to: string },
  ): Promise<Result<HomeEnergyReportData[]>> {
    return this.safeRequest('get', '/report/v1/combined-energy', {
      params: {
        from: toReportInstant(params.from),
        period: params.period,
        to: toReportInstant(params.to),
        unitId: id,
      },
      schema: HomeEnergyReportDataSchema.array(),
    })
  }

  /**
   * Fetch the internal-temperatures report (flow/return/tank/zone)
   * for an ATW unit. Same {@link Result} contract as {@link getAtaEnergy}.
   * @param id - Device id.
   * @param params - Query window.
   * @param params.from - ISO start timestamp (inclusive).
   * @param params.period - Aggregation period (e.g. `Daily`, `Hourly`).
   * @param params.to - ISO end timestamp (exclusive).
   * @returns Success with the report datasets, or a typed failure.
   */
  public async getAtwInternalTemperatures(
    id: string,
    params: { from: string; period: string; to: string },
  ): Promise<Result<HomeReportData[]>> {
    return this.#fetchReport('/report/v1/internaltemperatures', id, params)
  }

  /**
   * Fetch the error-log entries for a unit; the registry model's
   * connection type selects the unit path. Same {@link Result} contract
   * as {@link getAtaEnergy}.
   * @param id - Device id.
   * An unknown id folds into the `not-found` Result variant.
   * @returns Success with the entries (possibly empty), or a typed failure.
   */
  public async getErrorLog(id: string): Promise<Result<HomeErrorLogEntry[]>> {
    const model = this.#modelResultFor(id)
    if (!model.ok) {
      return model
    }
    return this.safeRequest(
      'get',
      `${model.value.isAta() ? ATA_UNIT_PATH : ATW_UNIT_PATH}/${id}/errorlog`,
      { schema: HomeErrorLogEntryListSchema },
    )
  }

  /**
   * Fetch RSSI telemetry for a device (ATA or ATW). Same {@link Result}
   * contract as {@link getAtaEnergy}.
   * @param id - Device id.
   * @param params - Query window.
   * @param params.from - ISO start timestamp (inclusive).
   * @param params.to - ISO end timestamp (exclusive).
   * @returns Success with the telemetry bundle, or a typed failure.
   */
  public async getSignal(
    id: string,
    params: { from: string; to: string },
  ): Promise<Result<HomeEnergyData>> {
    return this.safeRequest('get', `/telemetry/telemetry/actual/${id}`, {
      params: {
        from: toTelemetryDate(params.from),
        measure: 'rssi',
        to: toTelemetryDate(params.to),
      },
      schema: HomeEnergyDataSchema,
    })
  }

  /**
   * Fetch the temperature report for a unit; the registry model's
   * connection type selects the endpoint — ATA's trend summary or
   * ATW's comfort graph (outside / room / set temperature). Same
   * {@link Result} contract as {@link getAtaEnergy}.
   * @param id - Device id.
   * @param params - Query window.
   * @param params.from - ISO start timestamp (inclusive).
   * @param params.period - Aggregation period (e.g. `hour`, `day`).
   * @param params.to - ISO end timestamp (exclusive).
   * An unknown id folds into the `not-found` Result variant.
   * @returns Success with the report datasets, or a typed failure.
   */
  public async getTemperatures(
    id: string,
    params: { from: string; period: string; to: string },
  ): Promise<Result<HomeReportData[]>> {
    const model = this.#modelResultFor(id)
    if (!model.ok) {
      return model
    }
    return this.#fetchReport(
      model.value.isAta()
        ? '/report/v1/trendsummary'
        : '/report/v1/comfort-graph',
      id,
      params,
    )
  }

  /**
   * Refresh the user by fetching the `/context` identity. On failure
   * the last known user is returned unchanged: transient failures and
   * device-payload drift must not read as "logged out" — the
   * reactive-401 path (`reauthenticate()`) is the single owner of
   * clearing the authentication state, so a definitive rejection has
   * already nulled the user by the time the failure surfaces here.
   * A `404` is the one answer that is neither: the account has no
   * home, so this settles the no-home state — `null` user, empty
   * registry — rather than returning the last known one.
   * @returns The user or `null`.
   */
  public async getUser(): Promise<HomeUser | null> {
    try {
      await this.#fetchContext()
    } catch {
      // Deliberately swallowed: the request pipeline logged the
      // failure and a real 401 has cleared the user state already.
      // `#markNoHome` is the other, non-401 clearer: an account with
      // no home has no identity to report, and answers `null` here
      // without the failure ever surfacing.
    }
    return this.#user
  }

  /**
   * Whether a session stands: one `/context` has answered for, by
   * naming who is signed in or with the `404` of an account that has no
   * MELCloud Home home, or one this client holds and that no answer
   * has refused. A session that stands is NOT a promise of an identity,
   * nor of a registry: {@link user} and {@link context} stay `null`
   * until `/context` has named the user, and for good on an account
   * with no home. What ends it is a refusal: a `401` the renewal could
   * not answer, or a sign-out.
   * @returns `true` while a session stands.
   */
  public isAuthenticated(): boolean {
    return this.#user !== null || this.#hasNoHome || this.hasPersistedSession()
  }

  /**
   * Send a unit setpoint update to the BFF; the registry model's
   * connection type selects the wire path. On success, re-sync the
   * registry so it reflects the server-side effect of the write (the
   * PUT response itself does not echo device fields). On failure, the
   * typed transport error propagates and the sync is skipped — the
   * server state is presumed unchanged, so a re-fetch would be wasted
   * work. The mutation + post-sync orchestration lives in
   * `putAndSync`, where `@fetchDevices({ refresh, when: 'after' })`
   * applies the same post-mutation-refresh contract as Classic facades
   * — the refresh here being `syncRegistry()` instead of `api.fetch()`.
   * @param id - Target device id.
   * @param values - Partial setpoint payload matching the unit's
   * connection type — the shape is the caller's contract: the BFF
   * binder silently drops keys the routed unit does not know.
   * @throws An {@link EntityNotFoundError} when the registry does not
   * hold the id.
   */
  public async updateValues(
    id: string,
    values: HomeDeviceValues,
  ): Promise<void> {
    await this.putAndSync(this.#modelFor(id).isAta(), id, values)
  }

  protected override clearPersistedSession(): void {
    this.#user = null
    this.#hasNoHome = false
    // The context getter promises "cleared on session invalidation":
    // without this, a logged-out client keeps exposing the previous
    // account's buildings and devices.
    this.#context = null
    this.accessToken = ''
    this.refreshToken = ''
    this.expiry = ''
    this.renewalBackoffUntil = ''
  }

  protected override clearRegistry(): void {
    this.#syncUnits([])
    this.#driftStreaks.clear()
  }

  protected override async doAuthenticate({
    password,
    username,
  }: LoginCredentials): Promise<void> {
    try {
      await this.#exchangeAndStoreTokens({
        credentials: { password, username },
        limits: this.#authLimits,
      })
    } catch (error) {
      // Normalize a transport-level `401 Unauthorized` from the BFF
      // into the shared {@link AuthenticationError} domain type so
      // callers of `authenticate()` get a stable error shape (mirror
      // of the Classic `LoginData: null → AuthenticationError` path) —
      // the core's `toAuthFailure`, over the `authFailureStatuses`
      // vocabulary this instance was built with (the default `[401]`).
      // Cognito refusals arrive already classified from token-auth;
      // the remaining non-401 errors (PAR failures, network timeouts)
      // propagate unchanged.
      if (
        isHttpError(error) &&
        error.response.status === HttpStatus.TooManyRequests
      ) {
        // The BFF/Cognito login throttle — the Home mirror of Classic's
        // ErrorId 6. Valid credentials, blocked endpoint: back off. The
        // 429 carries no window this layer reads, so the error announces
        // none and the caller keeps its own conservative pause.
        throw new AuthenticationThrottledError(
          'MELCloud Home is temporarily blocking sign-ins (too many attempts)',
        )
      }
      const authError = this.toAuthFailure(
        error,
        'MELCloud rejected the credentials',
      )
      if (authError !== null) {
        throw authError
      }
      throw error
    }
  }

  protected override async enforceRegistrySync(): Promise<void> {
    await this.#syncCycle()
  }

  protected getAuthHeaders(): Record<string, string> {
    return this.accessToken === ''
      ? {}
      : { Authorization: `Bearer ${this.accessToken}` }
  }

  protected override hasPersistedSession(): boolean {
    return (
      (this.accessToken !== '' &&
        this.expiry !== '' &&
        !isSessionExpired(this.expiry)) ||
      this.refreshToken !== ''
    )
  }

  // The `/context` `404` is this account's normal answer (see
  // `#requestContext`), so the request pipeline must not file it as an
  // API failure on every poll. Any other failure, including a `404`
  // from any other endpoint, logs as before.
  protected override logError(error: unknown): void {
    if (
      isHttpError(error) &&
      error.response.status === HttpStatus.NotFound &&
      error.config?.url === CONTEXT_PATH
    ) {
      return
    }
    super.logError(error)
  }

  /**
   * Home considers a session in need of refresh when the access
   * token is within {@link SESSION_REFRESH_AHEAD_MS} of its real
   * expiry. The forward window lets the shared `BaseAPI.ensureSession`
   * template renew the token pre-emptively via
   * {@link performSessionRefresh}, keeping the OIDC round-trip off
   * the request's critical path.
   * @returns `true` when a refresh should run before the next request.
   */
  protected override needsSessionRefresh(): boolean {
    return isSessionExpired(this.expiry, SESSION_REFRESH_AHEAD_MS)
  }

  /**
   * Home session refresh = try the cheap refresh-token exchange
   * first; if it gave no new tokens (or there is no refresh token),
   * fall through to a full {@link resumeSession} (re-auth from
   * persisted username/password), unless the host has given up: a
   * sign-in begun on a signal that has fired fails before it is sent,
   * and books a pause on sign-ins for a sign-in nobody made.
   * `resumeSession` logs + swallows on failure; the 401 retry path on
   * the triggering request handles hard errors.
   */
  protected override async performSessionRefresh(): Promise<void> {
    if (
      (this.refreshToken !== '' &&
        (await this.#refreshAccessToken()) === 'renewed') ||
      this.abortSignal?.aborted === true
    ) {
      return
    }
    await this.resumeSession()
  }

  /**
   * Reactive-401 recovery for Home: the cheap refresh-token exchange
   * first, then a full {@link resumeSession}. The session is cleared
   * between the two only when the server has had its word on it: the
   * token endpoint refused the renewal, or there was no refresh token
   * to renew with, and the `401` then stands alone. A renewal that
   * failed without a refusal (a server error, a throttle, an answer
   * cut short or unreadable, a transport failure, the host's abort)
   * says nothing of the grant, which stays, renewed again once the
   * pause the endpoint was given has run; cleared there, a host with
   * no credentials at hand lost for good a session nobody had refused.
   * No sign-in follows once the host has given up. The shared
   * {@link AuthRetryPolicy} replays the original request on success.
   * @returns `true` when the instance is authenticated afterwards.
   */
  protected override async reauthenticate(): Promise<boolean> {
    const renewal =
      this.refreshToken === '' ? 'refused' : await this.#refreshAccessToken()
    if (renewal === 'renewed') {
      return true
    }
    if (renewal === 'refused') {
      this.clearPersistedSession()
    }
    return this.abortSignal?.aborted !== true && this.resumeSession()
  }

  /**
   * The base probe's `syncRegistry()` runs `fetch()`, which hits
   * `/context` once and hydrates `context`/`user` AND the device
   * registry in a single request; an expired token triggers the
   * pipeline's 401-retry + refresh-token flow along the way. The
   * verdict reads ONE thing: whether a session stands once the probe is
   * over ({@link isAuthenticated}). One the BFF answered for stands, by
   * naming who is signed in or with the `404` of an account with no
   * home. So does one the probe got no verdict on (a server error
   * through every retry, a throttle, an identity that cannot be read,
   * a start aborted on the way): nobody refused its tokens, and a full
   * sign-in over them buys a second read of the listing and no more,
   * which the next sync gives without one. It cost a sign-in the
   * upstream throttles, at every such start of a host whose client
   * lives one request, and with no stored credentials it announced as
   * lost a session that was alive. What the probe REFUSED does not
   * stand: a `401` the renewal could not answer has cleared the tokens
   * by the time the verdict is read. A registry the probe could not
   * read is the next sync's to heal.
   * @returns `true` while a session stands after the probe.
   */
  protected override reuseSucceeded(): boolean {
    return this.isAuthenticated()
  }

  // The registry refresh both entry points share. It carries the sync
  // notification, so a failed refresh never announces a completed sync
  // — consumers would rewrite stale values as if they were fresh.
  @syncDevices()
  async #syncCycle(): Promise<HomeBuilding[]> {
    return this.runSyncCycle(async () => {
      const data = await this.#fetchContext()
      if (data === null) {
        // `#markNoHome` already emptied the registry, on whichever
        // entry point saw the 404.
        return []
      }
      const events = this.#syncUnits(
        // Guest entries first: the collapse keeps the LAST entry per
        // id, so a device duplicated across `buildings` and
        // `guestBuildings` keeps its owned tag and reaches the registry
        // once — a second pass would count twice in every per-sync
        // tally (#1804).
        collapseByUnitId([
          ...data.guestBuildings.flatMap((building) =>
            toTypedDevices(building, false),
          ),
          ...data.buildings.flatMap((building) =>
            toTypedDevices(building, true),
          ),
        ]),
      )
      for (const event of events) {
        this.#reportConnectivity(event)
      }
      return [...data.buildings, ...data.guestBuildings]
    })
  }

  /**
   * Core of {@link updateValues}: perform the PUT on the unit path the
   * connection type selects and, on success, trigger a post-mutation
   * registry refresh via `@fetchDevices({ refresh, when: 'after' })`.
   * Throws on PUT failure so the decorator skips the sync (failed
   * mutation → server state unchanged → re-fetch wasted). Sync failures
   * after a successful PUT are logged and swallowed by the decorator
   * itself, preserving the "mutation landed" truth even when the
   * post-refresh flakes. The ATW payload is translated to its wire form
   * before the request, so an out-of-vocabulary zone mode still aborts
   * before anything is sent.
   * @param isAta - Whether the unit is air-to-air (else air-to-water).
   * @param id - Target device id.
   * @param values - Partial setpoint payload.
   */
  @fetchDevices({
    when: 'after',
    refresh: async (self: HomeAPI) => self.syncRegistry(),
  })
  private async putAndSync(
    isAta: boolean,
    id: string,
    values: HomeDeviceValues,
  ): Promise<void> {
    await this.request(
      'put',
      `${isAta ? ATA_UNIT_PATH : ATW_UNIT_PATH}/${id}`,
      { data: isAta ? values : toAtwWireValues(values) },
    )
  }

  async #exchangeAndStoreTokens(
    request: Parameters<typeof performTokenAuth>[0],
  ): Promise<void> {
    const tokens = await performTokenAuth(request)
    // Wholesale session replacement (the `doAuthenticate` contract):
    // wipe before storing so nothing from a previous account survives —
    // the stale context/user, or a refresh token `#storeTokens` keeps
    // when the response omits one. The refresh path must NOT wipe: a
    // renewal extends the same session.
    this.clearPersistedSession()
    this.#storeTokens(tokens)
  }

  /**
   * Fetch the user context from the BFF and update local state.
   * Shared by `getUser()` and `list()`.
   *
   * Two-stage parse: the identity slice is validated first, so any
   * successful `/context` round-trip marks the session authenticated —
   * device-payload drift must degrade the registry, never the
   * authentication state (a strict-only parse used to read as
   * "unauthenticated" and re-open the settings login form). The full
   * payload is then parsed strictly; on drift the salvage schema
   * recovers everything that still validates per unit, and the drift
   * is ONE event while it lasts — a streak keyed on the refused paths,
   * reported when it opens, when the paths change and at most every
   * reminder window, closed by one line when the strict parse holds
   * again — rather than a line per fetch.
   * @returns The fetched home context.
   */
  async #fetchContext(): Promise<HomeContext | null> {
    const raw = await this.#requestContext()
    if (raw === null) {
      return null
    }
    this.#user = parseUser(
      parseOrThrow(HomeUserContextSchema, raw, 'GET /context'),
    )
    const strict = HomeContextSchema.safeParse(raw)
    this.#recordDrift(strict, raw)
    const data = strict.success
      ? strict.data
      : parseOrThrow(HomeResilientContextSchema, raw, 'GET /context (salvage)')
    this.#context = data
    return data
  }

  /**
   * Issue a report GET (`trendsummary`, `comfort-graph`, or
   * `internaltemperatures`) — all three endpoints accept the same
   * `unitId` + `from`/`period`/`to` query shape and return the same
   * dataset envelope.
   * @param path - Report endpoint URL.
   * @param id - Device id (sent as `unitId`).
   * @param params - Query window.
   * @param params.from - ISO start timestamp (inclusive).
   * @param params.period - Aggregation period (e.g. `Daily`, `Hourly`).
   * @param params.to - ISO end timestamp (exclusive).
   * @returns Success with the report datasets, or a typed failure.
   */
  async #fetchReport(
    path: string,
    id: string,
    params: { from: string; period: string; to: string },
  ): Promise<Result<HomeReportData[]>> {
    return this.safeRequest('get', path, {
      params: {
        from: toReportInstant(params.from),
        period: params.period,
        to: toReportInstant(params.to),
        unitId: id,
      },
      schema: HomeReportDataSchema.array(),
    })
  }

  // What a renewal of the grant still held leaves behind: the tokens it
  // gave, or, when it said nothing of the grant, the pause the token
  // endpoint is given. The host's own abort pauses nothing.
  #keepRenewal(renewal: TokenRenewal): void {
    if (renewal.kind === 'renewed') {
      this.#storeTokens(renewal.tokens)
      this.renewalBackoffUntil = ''
    } else if (
      renewal.kind === 'undecided' &&
      this.abortSignal?.aborted !== true
    ) {
      this.#pauseRenewals(renewal.retryAfter)
    }
  }

  // The state an account with no home settles into: no identity, no
  // context, and the marker up — so the session reads valid and nothing
  // ever tries to sign in again on its behalf.
  #markNoHome(): void {
    const wasKnown = this.#hasNoHome
    this.#user = null
    this.#context = null
    this.#hasNoHome = true
    // Emptied here rather than at one call site, so the state is the
    // same whichever entry point observed the `404`.
    this.#syncUnits([])
    // Once per episode, not once per sync cycle: the timer keeps
    // polling so a home created later is picked up, and a settled
    // state must not read as a minute-by-minute alarm.
    if (!wasKnown) {
      this.logger.log(
        'This account has no MELCloud Home home: signed in, nothing to sync',
      )
    }
  }

  // Per-unit endpoints differ by connection type; the registry is the
  // routing truth for an id the caller addresses blindly.
  #modelFor(id: string): HomeDevice {
    const model = this.#registry.getById(id)
    if (model === undefined) {
      throw new EntityNotFoundError('Device', { entityId: id })
    }
    return model
  }

  // Non-throwing twin of `#modelFor` for the Result-returning read
  // paths: an unknown id folds into the `not-found` variant.
  #modelResultFor(id: string): Result<HomeDevice> {
    const model = this.#registry.getById(id)
    return model === undefined
      ? err({ entityId: id, kind: 'not-found' })
      : ok(model)
  }

  #pauseRenewals(retryAfter: Temporal.Duration | null): void {
    const pause = toRenewalPause(retryAfter)
    this.renewalBackoffUntil = String(
      Temporal.Now.instant().add(pause).epochMilliseconds,
    )
    this.logger.log(`Token renewals paused for ${formatDurationHuman(pause)}`)
  }

  // The drift streak's two moves: a strict parse that holds closes it
  // with one line counting the drifting fetches (a fetch whose salvage
  // threw counts too — the drift is recorded before that parse, so the
  // line survives it); a refusal reports it when it opens, when its
  // paths change and once per reminder window. The streak is keyed on
  // the refused paths alone; the pruned units are the MESSAGE, named
  // so the report says which unit went stale (com.melcloud degrades a
  // pruned device to a warning over frozen values), with the paths
  // relative to each entry — and received values never appear, the
  // ZodError `cause` carrying types only.
  #recordDrift(
    strict: ReturnType<typeof HomeContextSchema.safeParse>,
    raw: unknown,
  ): void {
    if (strict.success) {
      const fetches = this.#driftStreaks.close(CONTEXT_DRIFT_SUBJECT)
      if (fetches !== null) {
        this.logger.log(
          `Home context matches the strict schema again after ${String(fetches)} drifting ${fetches === 1 ? 'fetch' : 'fetches'}`,
        )
      }
      return
    }
    if (
      !this.#driftStreaks.shouldReport(
        CONTEXT_DRIFT_SUBJECT,
        describeRefusedPaths(strict.error),
      )
    ) {
      return
    }
    const dropped = collectDroppedHomeUnits(raw, strict.error).map(
      ({ id, paths, type }) =>
        `${describeUnit(type, id)} (${paths.join(', ')})`,
    )
    // Built in two steps: Sonar refuses a template literal nested in
    // another (S4624), and the suffix is empty when only building-level
    // fields drifted.
    const droppedSuffix =
      dropped.length === 0 ? '' : ` dropped ${dropped.join(', ')}`
    this.logger.error(
      `Home context drifted from the strict schema; salvaging device entries:${droppedSuffix}`,
      strict.error,
    )
  }

  /**
   * Use the refresh token to obtain a fresh access token, and store
   * what the exchange gave. An exchange that gave no verdict leaves the
   * token endpoint alone for the time it asked, a minute when it named
   * none, two hours at most: kept, the grant was otherwise renewed
   * again ahead of every request and once more on its `401`. The
   * host's own abort says nothing of the endpoint and pauses nothing.
   * The grant may change hands while the endpoint answers (a sign-out
   * ends it, a sign-in or another renewal replaces it): what the
   * exchange says of the grant left behind then stores nothing and
   * ends nothing, and the session held is what the caller reads.
   * @returns What the renewal came to for the session held.
   */
  async #refreshAccessToken(): Promise<TokenRenewal['kind']> {
    if (
      Number(this.renewalBackoffUntil) >
      Temporal.Now.instant().epochMilliseconds
    ) {
      return 'undecided'
    }
    const { refreshToken } = this
    const renewal = await refreshAccessToken({
      limits: this.#authLimits,
      logger: this.logger,
      refreshToken,
    })
    if (this.refreshToken !== refreshToken) {
      return this.refreshToken === '' ? 'undecided' : 'renewed'
    }
    this.#keepRenewal(renewal)
    return renewal.kind
  }

  // Edge-triggered and deliberately unthrottled: one line when a unit's
  // `isConnected` streak opens, one (an error) when it outlives the
  // stale window — the predicate the facade's `isAvailable` flips on,
  // read at the next sync, so the line trails the flip by at most one
  // sync interval (about a minute at Home's default cadence) and a
  // diagnostic report can DATE a greyed tile — and one when it closes.
  // No reminder and no coalescing by design: whether the flag ever
  // reads `false` on a healthy unit is not known (12/12 `true` on the
  // ones probed), so if it flaps minute to minute
  // the open/close pairs ARE the finding a report must show, and at
  // Home's one-minute cadence that is still two lines per flap, never a
  // line per fetch (the 59.1.0/59.2.0 storms were lines per fetch).
  #reportConnectivity({ transition, unit }: HomeConnectivityEvent): void {
    const subject = describeUnit(unit.type, unit.id)
    switch (transition.kind) {
      case 'disconnected': {
        this.logger.log(
          `${subject} reads disconnected (isConnected: false) since ${toUtcInstantString(transition.since)}; it reads unavailable after ${STALE_WINDOW} of continuous disconnection`,
        )
        break
      }
      case 'reconnected': {
        this.logger.log(
          `${subject} reads connected again after ${formatStreakAge(transition.since)} (${String(transition.syncs)} disconnected ${transition.syncs === 1 ? 'sync' : 'syncs'})`,
        )
        break
      }
      case 'stale': {
        this.logger.error(
          `${subject} has read disconnected for over ${STALE_WINDOW}, since ${toUtcInstantString(transition.since)}; it now reads unavailable`,
        )
        break
      }
    }
  }

  // Sole owner of the no-home marker, in both directions: a `404` raises
  // it, any answer at all clears it. Answers `null` for that one failure
  // which is not a failure — an account with no home. Every other status
  // propagates, so a real transport or authorization problem still
  // reaches the retry and sign-in paths untouched.
  async #requestContext(): Promise<unknown> {
    try {
      const raw = await this.requestData('get', CONTEXT_PATH)
      this.#hasNoHome = false
      return raw
    } catch (error) {
      if (
        !isHttpError(error) ||
        error.response.status !== HttpStatus.NotFound
      ) {
        throw error
      }
      this.#markNoHome()
      return null
    }
  }

  #storeTokens({
    access_token: accessToken,
    expires_in: expiresIn,
    refresh_token: refreshToken,
  }: HomeTokenResponse): void {
    this.accessToken = accessToken
    if (refreshToken !== undefined && refreshToken !== '') {
      this.refreshToken = refreshToken
    }
    this.expiry = Temporal.Now.instant().add({ seconds: expiresIn }).toString()
  }

  // The registry and the stored starts of its disconnection streaks move
  // as one: the stored ones open the streaks of the units that join, and
  // what is stored is then read off the registry, so that a unit that
  // reconnects, or leaves the listing, leaves it too. Written when it
  // changes, never once per sync.
  #syncUnits(units: TypedHomeDeviceData[]): readonly HomeConnectivityEvent[] {
    const events = this.#registry.syncDevices(
      units,
      parseHomeDisconnections(this.disconnections),
    )
    const disconnections = formatHomeDisconnections(this.#registry.getDevices())
    if (disconnections !== this.disconnections) {
      this.disconnections = disconnections
    }
    return events
  }
}
