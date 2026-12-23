import type { HomeAPIAdapter } from '../api/index.ts'
import type { ClassicOperationMode } from '../constants.ts'
import type { HomeDevice } from '../entities/home-device.ts'
import type { HomeOperationMode } from '../enum-mappings.ts'
import type { TemperatureRange } from '../temperature-range.ts'
import { tolerateNoChanges } from '../errors/index.ts'
import {
  type AggregatedHolidayModeState,
  type HolidayModeUpdate,
  aggregateHolidayModeStates,
} from '../holiday-mode.ts'
import {
  type AggregatedProtectionState,
  type ProtectionUpdate,
  aggregateProtectionStates,
} from '../protection.ts'
import {
  type ClassicGroupState,
  type HomeAtaDeviceData,
  type HomeProtectionUnits,
  type Result,
  ok,
} from '../types/index.ts'
import { resolved } from '../utils.ts'
import type { HomeDeviceAtaFacade } from './home-device-ata.ts'
import { sharedRange } from './ata-setpoint.ts'
import {
  aggregateClassicAtaGroupStates,
  homeGroupMemberModes,
  toClassicAtaGroupState,
  toHomeAtaValues,
} from './home-ata-group.ts'
import {
  toHomeHolidayModeState,
  toHomeProtectionState,
} from './home-base-device.ts'
import {
  pushHomeFrostProtection,
  pushHomeHolidayMode,
  pushHomeOverheatProtection,
  toHomeProtectionUnits,
} from './home-protection.ts'
import { settleWrites } from './settle-writes.ts'

/**
 * Resolves the cached ATA device facade for a registry model — supplied by
 * the facade manager so building facades reuse its per-device cache.
 * @internal
 */
type HomeAtaFacadeResolver = (
  model: HomeDevice<HomeAtaDeviceData>,
) => HomeDeviceAtaFacade

/**
 * Facade for one `/context` building: the account-level multi-device
 * target. MELCloud Home has no building endpoint, so the per-target
 * contract is emulated over the members — reads aggregate the synced
 * member states (fields where members diverge fold to `null`, the
 * mixed marker) and writes fan out to every member, or ride the batch
 * protection endpoints with the members' ids. The ATA group contract
 * (`getGroup`, `getMemberOperationModes`, `getTemperatureRange`,
 * `updateGroupState`) covers the ATA members only, like the official
 * app's group screen.
 * @category Facades
 */
export class HomeBuildingFacade {
  public readonly id: string

  /**
   * The building's devices as currently registered, both connection
   * types; re-resolved on every access so syncs (units added, removed
   * or re-homed) are followed.
   * @returns The member device models.
   */
  public get devices(): HomeDevice[] {
    return this.#api.registry
      .getDevices()
      .filter((device) => device.building.id === this.id)
  }

  /**
   * Display name of the building, as of the latest sync that still holds
   * one of its devices; the last observed name once emptied.
   * @returns The user-facing label of the account's building.
   */
  public get name(): string {
    const [device] = this.devices
    if (device !== undefined) {
      this.#name = device.building.name
    }
    return this.#name
  }

  /**
   * Whether any member can hold an overheat protection — the feature is
   * ATA-only, so a building without ATA members has nothing to protect.
   * @returns `true` when at least one member is an ATA unit.
   */
  public get supportsOverheat(): boolean {
    return this.#ataDevices.length > 0
  }

  readonly #api: HomeAPIAdapter

  readonly #getFacade: HomeAtaFacadeResolver

  #name: string

  get #ataDevices(): HomeDevice<HomeAtaDeviceData>[] {
    return this.devices.filter((device) => device.isAta())
  }

  get #memberUnits(): HomeProtectionUnits {
    return toHomeProtectionUnits(
      this.#api,
      this.devices.map(({ id }) => id),
    )
  }

  /**
   * Builds a facade for one `/context` building.
   * @param api - Home API client (carries the device registry).
   * @param building - Identity of the `/context` building.
   * @param building.id - Identifier the target is keyed on.
   * @param building.name - Display name captured at build time.
   * @param getFacade - Resolver returning the cached device facade for an
   * ATA member model (the group contract's clamping path).
   */
  public constructor(
    api: HomeAPIAdapter,
    building: { id: string; name: string },
    getFacade: HomeAtaFacadeResolver,
  ) {
    this.#api = api
    this.id = building.id
    this.#name = building.name
    this.#getFacade = getFacade
  }

  /**
   * Reads the members' aggregated frost protection: fields every member
   * agrees on carry the shared value, diverging fields fold to `null`.
   * No wire call — the synced `/context` states are reused.
   * @returns A success result wrapping the aggregated state.
   */
  public async getFrostProtection(): Promise<
    Result<AggregatedProtectionState>
  > {
    const members = await resolved(this.devices)
    return ok(
      aggregateProtectionStates(
        members.map(({ data }) => toHomeProtectionState(data.frostProtection)),
      ),
    )
  }

  /**
   * Read the building's aggregated ATA group state: fields where every
   * ATA member agrees carry the shared value, diverging fields fold to
   * `null` (the wire's mixed marker). No wire call — members' synced
   * states are reused.
   * @returns A success result wrapping the aggregated group state.
   */
  public async getGroup(): Promise<Result<ClassicGroupState>> {
    const members = await resolved(this.#ataDevices)
    return ok(
      aggregateClassicAtaGroupStates(
        members.map((device) =>
          toClassicAtaGroupState(this.#getFacade(device)),
        ),
      ),
    )
  }

  /**
   * Reads the members' aggregated holiday-mode window, each member's
   * bounds projected from its own clock onto the caller's before the
   * fold. Same fold as {@link getFrostProtection}; no wire call.
   * @returns A success result wrapping the aggregated state.
   */
  public async getHolidayMode(): Promise<Result<AggregatedHolidayModeState>> {
    const members = await resolved(this.devices)
    return ok(
      aggregateHolidayModeStates(
        members.map(({ data }) =>
          toHomeHolidayModeState(data.holidayMode, {
            from: data.timeZone,
            to: this.#api.timezone,
          }),
        ),
      ),
    )
  }

  /**
   * Member operation modes in the one group vocabulary
   * (Classic-numbered), the ATA members projected through the
   * operation-mode bijection — the same read the Classic zone facades
   * answer, from the synced `/context` states with no wire call.
   * @param options - Member filter.
   * @param options.poweredOnly - `true` keeps only powered-on members.
   * @returns One mode per kept ATA member, in member order.
   */
  public getMemberOperationModes({
    poweredOnly: isPoweredOnly,
  }: {
    poweredOnly: boolean
  }): ClassicOperationMode[] {
    return homeGroupMemberModes(
      this.#ataDevices.map((device) => this.#getFacade(device)),
      isPoweredOnly,
    )
  }

  /**
   * Reads the ATA members' aggregated overheat protection (the feature
   * is ATA-only — ATW members hold none and are left out of the fold).
   * Same fold as {@link getFrostProtection}; no wire call.
   * @returns A success result wrapping the aggregated state.
   */
  public async getOverheatProtection(): Promise<
    Result<AggregatedProtectionState>
  > {
    const members = await resolved(this.#ataDevices)
    return ok(
      aggregateProtectionStates(
        members.map(({ data }) =>
          toHomeProtectionState(data.overheatProtection),
        ),
      ),
    )
  }

  /**
   * The setpoint range the ATA members share for an operation mode, off
   * their synced `/context` capabilities: no request is sent. It is the
   * read every group answers; a write to this building is held by each
   * member within its OWN bounds, whatever this answers.
   * @param mode - Operation mode to resolve, in either vocabulary; left
   * out or `null`, each member is read in the mode it is in.
   * @returns The interval every ATA member resolves, or `null` when
   * they resolve different ones, when one resolves none, or when the
   * building holds no ATA member.
   */
  public getTemperatureRange(
    mode?: ClassicOperationMode | HomeOperationMode | null,
  ): TemperatureRange | null {
    return sharedRange(
      this.#ataDevices.map((device) =>
        this.#getFacade(device).getTemperatureRange(mode),
      ),
    )
  }

  /**
   * Updates every member's frost protection in one batch write, bounds
   * clamped into range.
   * @param update - The new frost-protection settings.
   */
  public async updateFrostProtection(update: ProtectionUpdate): Promise<void> {
    await pushHomeFrostProtection(this.#api, this.#memberUnits, update)
  }

  /**
   * Apply a Classic group state to every ATA member device. The delta is
   * translated to the Home vocabulary once, then fanned out, and every
   * member gets the PUT — one already holding the values included: Home's
   * update refuses only a payload with no defined value (a tolerated
   * `NoChangesError`), never one the member matches. An all-null delta
   * translates to nothing and resolves without a wire call.
   * @param state - Partial Classic group state to push to the members.
   * @throws The single member failure, or an `AggregateError` bundling
   * every member failure when more than one PUT rejects.
   */
  public async updateGroupState(state: ClassicGroupState): Promise<void> {
    const values = toHomeAtaValues(state)
    if (Object.keys(values).length === 0) {
      return
    }
    await settleWrites(
      this.#ataDevices.map(async (device) =>
        tolerateNoChanges(async () =>
          this.#getFacade(device).updateValues(values),
        ),
      ),
      'Group update failed on members',
    )
  }

  /**
   * Updates every member's holiday-mode window; an enabled window goes
   * out on the members' own clock, one batch write per clock they sit
   * on.
   * @param update - The new holiday-mode window.
   * @throws A {@link RangeError}, before any request, when an enabled
   * window is malformed or ends before it can start; the single failed
   * write, or an `AggregateError` bundling every failure when more than
   * one rejects.
   */
  public async updateHolidayMode(update: HolidayModeUpdate): Promise<void> {
    await pushHomeHolidayMode(this.#api, this.#memberUnits, update)
  }

  /**
   * Updates the ATA members' overheat protection in one batch write
   * (ATW members are dropped — the feature is ATA-only); resolves
   * without a wire call when the building has no ATA member.
   * @param update - The new overheat-protection settings.
   */
  public async updateOverheatProtection(
    update: ProtectionUpdate,
  ): Promise<void> {
    await pushHomeOverheatProtection(this.#api, this.#memberUnits, update)
  }

  /**
   * Powers every member on or off — the per-target fan-out mirror of
   * the device facades' `updatePower`.
   * @param isOn - `true` to power on, `false` to power off.
   * @throws The single member failure, or an `AggregateError` bundling
   * every member failure when more than one PUT rejects.
   */
  public async updatePower(isOn = true): Promise<void> {
    await settleWrites(
      this.devices.map(async ({ id }) =>
        this.#api.updateValues(id, { power: isOn }),
      ),
      'Power update failed on members',
    )
  }
}
