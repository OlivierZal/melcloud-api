import type { HomeRegistry } from '../entities/home-registry.ts'
import type {
  HomeBuilding,
  HomeDeviceValues,
  HomeEnergyData,
  HomeEnergyReportData,
  HomeErrorLogEntry,
  HomeFrostProtectionPostData,
  HomeHolidayModePostData,
  HomeOverheatProtectionPostData,
  HomeReportData,
  HomeUser,
  Result,
} from '../types/index.ts'
import type {
  BaseAPIAdapter,
  BaseAPIConfig,
  BaseAPISettings,
  SyncCallback,
} from './types.ts'

/**
 * Injectable contract for the MELCloud Home API client.
 *
 * Mirrors the public surface of the {@link HomeAPI} class with
 * property-with-arrow syntax so facades, mocks, and tests can
 * reference methods safely (`expect(api.updateValues)`,
 * `mock<HomeAPIAdapter>({...})`) without triggering `unbound-method`
 * lint — the class has real methods that carry `this`, whereas this
 * interface declares them as plain functions with no implicit
 * binding.
 *
 * Per-unit endpoints share one verb per concept (`updateValues`,
 * `getErrorLog`, `getTemperatures`); the registry model's connection
 * type routes the wire path, so callers never pick an ATA/ATW variant.
 * Two concepts are named by type instead, because one verb cannot
 * answer them: `getAtwInternalTemperatures` (no ATA counterpart
 * exists) and energy, which the two types read from different
 * endpoints in different envelopes (`getAtaEnergy`, `getAtwEnergy`).
 * @category Configuration
 */
export interface HomeAPIAdapter extends BaseAPIAdapter {
  /**
   * Emit the sync-complete event — the hook the `@syncDevices`-style
   * decorators call after a mutation; mirrors the Classic adapter.
   */
  readonly notifySync: SyncCallback
  /**
   * Home device registry with stable model references across syncs.
   */
  readonly registry: HomeRegistry
  /**
   * The currently authenticated user, or `null`.
   */
  readonly user: HomeUser | null
  /**
   * Fetch all buildings and sync the device registry — the heartbeat, mirroring
   * Classic `fetch()`.
   */
  readonly fetch: () => Promise<HomeBuilding[]>
  /**
   * Fetch energy telemetry (the cumulative consumption counter, in Wh) for an
   * ATA unit.
   */
  readonly getAtaEnergy: (
    id: string,
    params: { from: string; interval: string; to: string },
  ) => Promise<Result<HomeEnergyData>>
  /**
   * Fetch the combined-energy report (consumed and produced, in kWh) for an
   * ATW unit.
   */
  readonly getAtwEnergy: (
    id: string,
    params: { from: string; period: string; to: string },
  ) => Promise<Result<HomeEnergyReportData[]>>
  /**
   * Fetch the internal-temperatures report (flow/return/tank/zone) for an ATW
   * unit.
   */
  readonly getAtwInternalTemperatures: (
    id: string,
    params: { from: string; period: string; to: string },
  ) => Promise<Result<HomeReportData[]>>
  /**
   * Fetch the error log for a unit; the registry's connection type selects the
   * unit path.
   */
  readonly getErrorLog: (id: string) => Promise<Result<HomeErrorLogEntry[]>>
  /**
   * Fetch WiFi signal strength (RSSI) telemetry for a device.
   */
  readonly getSignal: (
    id: string,
    params: { from: string; to: string },
  ) => Promise<Result<HomeEnergyData>>
  /**
   * Fetch the temperature report for a unit; the registry's connection type
   * selects the endpoint.
   */
  readonly getTemperatures: (
    id: string,
    params: { from: string; period: string; to: string },
  ) => Promise<Result<HomeReportData[]>>
  /**
   * Fetch the current user's claims from the BFF. Returns `null` on failure.
   */
  readonly getUser: () => Promise<HomeUser | null>
  /**
   * Batch frost-protection write (device ids grouped in `units`), then refresh.
   */
  readonly updateFrostProtection: (
    postData: HomeFrostProtectionPostData,
  ) => Promise<void>
  /**
   * Batch holiday-mode write (device ids grouped in `units`), then refresh.
   */
  readonly updateHolidayMode: (
    postData: HomeHolidayModePostData,
  ) => Promise<void>
  /**
   * Batch overheat-protection write (ATA-only feature), then refresh.
   */
  readonly updateOverheatProtection: (
    postData: HomeOverheatProtectionPostData,
  ) => Promise<void>
  /**
   * Push a setpoint update (wire path from the registry's connection type),
   * then refresh.
   */
  readonly updateValues: (id: string, values: HomeDeviceValues) => Promise<void>
}

/**
 * Configuration options for the MELCloud Home API.
 * @category Configuration
 */
export interface HomeAPIConfig extends BaseAPIConfig {
  /**
   * Base URL of the MELCloud Home BFF server.
   */
  readonly baseURL?: string | undefined
  /**
   * BCP-47 locale tag for report chart labels (dates, times).
   * Defaults to the runtime locale when unset.
   */
  readonly locale?: string | undefined
  /**
   * IANA timezone identifier (e.g. `'Europe/Paris'`): the caller's
   * clock. Chart labels and day/hour windows are rendered on it (UTC
   * when unset), and a holiday-mode window is given and read back on it
   * (the host's zone when unset). Nothing on the wire is read with it,
   * each endpoint family having a clock of its own.
   */
  readonly timezone?: string | undefined
}

/**
 * Persistent settings managed by the Home API for session authentication.
 * @category Configuration
 */
export interface HomeAPISettings extends BaseAPISettings {
  /**
   * IdentityServer access token (Bearer).
   */
  readonly accessToken?: string | null
  /**
   * Since when each disconnected unit has been, a JSON object of instants
   * by unit id: what keeps a unit that reads unavailable so across a
   * restart, instead of available until the wait has run again.
   */
  readonly disconnections?: string | null
  /**
   * IdentityServer refresh token.
   */
  readonly refreshToken?: string | null
  /**
   * Until when a renewal the token endpoint gave no verdict on is not
   * asked again, in epoch milliseconds.
   */
  readonly renewalBackoffUntil?: string | null
}
