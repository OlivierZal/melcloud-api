import type { ClassicDeviceType } from '../constants.ts'
import type { ClassicSetDeviceData } from '../types/index.ts'
import { Temporal } from '../temporal.ts'
import { isUninitializedWireDate, plainDateTimeOf } from '../utils.ts'

/**
 * Hours of silence before a Classic unit reads `isAvailable: false`.
 * Day-scale by design: the listing's `LastTimeStamp` is building-local
 * wall clock (±14 h of worldwide skew) and its `Offline` flag is a
 * ~2-4 min staleness boolean that flaps on healthy units (live-probed
 * 2026-07-28), so nothing finer can be told apart.
 * @category Entities
 */
export const STALE_COMMUNICATION_HOURS = 24

/**
 * Hours of continuous disconnection before a Home unit reads
 * `isAvailable: false`. `isConnected` is MELCloud's own verdict, the one
 * its app shows a unit offline by, so there is no clock to allow for:
 * the hour is there for what comes back by itself, a router that
 * restarts, and for a flag that would flap on a healthy unit, which has
 * neither been seen nor been ruled out.
 * @category Entities
 */
export const STALE_DISCONNECTION_HOURS = 1

const hasOutlived = (since: Temporal.PlainDateTime, hours: number): boolean =>
  Temporal.Now.plainDateTimeISO('UTC').since(since).total('hours') > hours

/**
 * Whether a disconnection streak that opened at `since` has outlived
 * {@link STALE_DISCONNECTION_HOURS}: the ONE predicate behind Home's
 * `isAvailable` and its `stale` connectivity transition, so the facade
 * and the entity read the same clock against the same threshold: the
 * facade on every read, the entity on every sync, so the transition
 * follows a greyed tile at the next sync.
 * @param since - Start of the streak, UTC wall clock.
 * @returns `true` once the streak is older than the stale window.
 */
export const hasOutlivedStaleWindow = (
  since: Temporal.PlainDateTime,
): boolean => hasOutlived(since, STALE_DISCONNECTION_HOURS)

/**
 * What a Classic unit's listing stamp says of its silence, three ways:
 * `true` past {@link STALE_COMMUNICATION_HOURS}, `false` within it, and
 * `null` when the stamp cannot be read — which says nothing either way.
 * {@link hasStoppedCommunicating} reads that third answer as heard
 * from; the line that reports a communication edge reads it to SAY the
 * stamp carries no date, where dating the edge with it would be false.
 * @param lastTimestamp - The listing's `LastTimeStamp`.
 * @returns The verdict, or `null` for a stamp that cannot be read.
 */
export const readCommunicationSilence = (
  lastTimestamp: string,
): boolean | null => {
  try {
    return hasOutlived(
      Temporal.PlainDateTime.from(lastTimestamp),
      STALE_COMMUNICATION_HOURS,
    )
  } catch {
    return null
  }
}

/**
 * Whether a Classic unit's last communication, as its listing stamps
 * it, is older than {@link STALE_COMMUNICATION_HOURS}: the ONE
 * predicate behind Classic's `isAvailable` and its `stale`
 * communication edge, read by the facade on every read and by the
 * entity on every sync. `LastTimeStamp` is building-local wall clock
 * and the anchor deliberately UTC, not the configured zone: UTC bounds
 * a healthy unit's apparent silence at 14 h for any pair of host and
 * building zones, where a configured-zone anchor could reach 26 h
 * (a UTC+13 host, a UTC-11 building) and flag a live unit. A stamp
 * that cannot be read, or one ahead of the clock, reads as heard from:
 * no unit is greyed on a stamp nobody can read.
 * @param lastTimestamp - The listing's `LastTimeStamp`.
 * @returns `true` once the unit has been silent for over the window.
 */
export const hasStoppedCommunicating = (lastTimestamp: string): boolean =>
  readCommunicationSilence(lastTimestamp) === true

/**
 * Since when a Classic unit has been silent, as the answer to a write
 * dates it. MELCloud takes an order for a unit it has lost like any
 * other, with a `200`: the date alone tells a host that the unit has not
 * received it. It is on the UTC clock, where the listing's
 * `LastTimeStamp` is on the building's: read so, it was within four
 * minutes of the server's own `date` header on each of 33 answers of
 * healthy units (thirty of five air-to-air units, three of an
 * air-to-water one, September to November 2026), `Offline: true` or not.
 * So an hour is enough here, {@link STALE_DISCONNECTION_HOURS}, where
 * the listing needs a day. It moves no unit's `isAvailable`.
 * @param answer - MELCloud's answer to a device write.
 * @param answer.LastCommunication - When it last heard from the unit.
 * @returns The date, UTC wall clock; `null` for a unit heard from within
 * the hour, and for a date that cannot be read.
 * @category Entities
 */
export const readAnsweredSilence = ({
  LastCommunication: lastCommunication,
}: Pick<
  ClassicSetDeviceData<ClassicDeviceType>,
  'LastCommunication'
>): Temporal.PlainDateTime | null => {
  const since = plainDateTimeOf(lastCommunication)
  return since !== null &&
    !isUninitializedWireDate(lastCommunication) &&
    hasOutlivedStaleWindow(since)
    ? since
    : null
}

/**
 * Cross-dialect reachability contract: `true` while MELCloud can deliver writes
 * to the unit.
 * @category Entities
 */
export interface AvailabilityAware {
  readonly isAvailable: boolean
}

/**
 * Cross-dialect fault contract: what the unit ITSELF reports — a fault
 * MELCloud relays (an indoor/outdoor communication error, a sensor
 * failure), never one the cloud or this SDK raised. Orthogonal to
 * {@link AvailabilityAware}: a faulted unit usually stays reachable and
 * keeps answering writes, which is exactly why a consumer must say so.
 * @category Entities
 */
export interface FaultAware {
  /**
   * The fault as the dialect words it on the read: Classic's
   * `ErrorMessages`, a sentence in the account's language (`E6 : …`);
   * Home's `ErrorCode` setting, the code alone (`E6`). `null` while there
   * is no fault, or when the read gives no wording.
   */
  readonly errorMessage: string | null
  /**
   * `true` while the unit reports a fault of its own (Classic `HasError`,
   * Home `isInError`).
   */
  readonly isInError: boolean
}

/**
 * Base identifiable contract: an id (numeric on Classic, GUID string on
 * Home) and a display name.
 * @template TId - Identifier type; defaults to Classic's numeric ids.
 * @category Entities
 */
export interface Identifiable<TId extends number | string = number> {
  readonly id: TId
  readonly name: string
}
