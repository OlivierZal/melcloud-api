import { Temporal } from '../temporal.ts'
import { HomeDisconnectionsSchema } from '../validation/index.ts'
import type { HomeDevice } from './home-device.ts'

// What a client stores of its disconnected units for the client that
// comes next: since when each has been, by unit id. The `/context`
// listing says that a unit has lost its link and never since when.

/**
 * Spells a streak's start, UTC wall clock by construction, as the
 * instant it is, with its own `Z`.
 * @param since - Start of the streak, UTC wall clock.
 * @returns The instant, to the second.
 */
export const toUtcInstantString = (since: Temporal.PlainDateTime): string =>
  since.toZonedDateTime('UTC').toInstant().toString({ smallestUnit: 'second' })

const fromUtcInstantString = (instant: string): Temporal.PlainDateTime =>
  Temporal.Instant.from(instant).toZonedDateTimeISO('UTC').toPlainDateTime()

/**
 * Writes down since when each disconnected unit has been.
 * @param devices - The units to look at, connected ones included.
 * @returns A JSON object of instants by unit id, ids sorted so that the
 * same streaks always read alike; `''`, the settings' cleared value,
 * when no unit is disconnected.
 */
export const formatHomeDisconnections = (
  devices: readonly HomeDevice[],
): string => {
  const entries = devices
    .flatMap(({ disconnectedSince, id }): [id: string, since: string][] =>
      disconnectedSince === null
        ? []
        : [[id, toUtcInstantString(disconnectedSince)]],
    )
    .toSorted(([id], [other]) => id.localeCompare(other))
  return entries.length === 0 ? '' : JSON.stringify(Object.fromEntries(entries))
}

/**
 * Reads back what {@link formatHomeDisconnections} wrote. A text that
 * cannot be read dates nothing, and the streaks open at the sync that
 * finds them: no unit is greyed on a date nobody can read.
 * @param text - The stored text, `''` for none.
 * @returns The start (UTC) of each stored streak, by unit id.
 */
export const parseHomeDisconnections = (
  text: string,
): ReadonlyMap<string, Temporal.PlainDateTime> => {
  if (text === '') {
    return new Map()
  }
  try {
    const stored = HomeDisconnectionsSchema.parse(JSON.parse(text))
    return new Map(
      Object.entries(stored).map(([id, since]) => [
        id,
        fromUtcInstantString(since),
      ]),
    )
  } catch {
    return new Map()
  }
}
