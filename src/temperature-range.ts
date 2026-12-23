import type { HomeOperationMode } from './enum-mappings.ts'

// Per-mode ATA setpoint bounds: the cross-dialect surface both APIs
// advertise under different spellings, and the single place where the
// five operation modes collapse onto the three ranges the hardware
// actually distinguishes.

/**
 * The three intervals an ATA unit advertises, whichever API describes
 * it. Both dialects publish exactly these pairs; only the field
 * spelling differs, so each facade supplies them and the resolution
 * below is shared.
 * @category Facades
 */
export interface AtaTemperatureBounds {
  /**
   * Bounds enforced in automatic mode.
   */
  readonly automatic: TemperatureRange
  /**
   * Bounds shared by cooling and drying.
   */
  readonly coolDry: TemperatureRange
  /**
   * Bounds shared by heating and fan.
   */
  readonly heatFan: TemperatureRange
}

/**
 * A setpoint interval in °C, inclusive on both ends — the cross-dialect
 * read twin of the raw bounds each API advertises: Classic maps its
 * `MinTemp*`/`MaxTemp*` wire fields onto it, Home its camelCase
 * `minTemp*`/`maxTemp*` capabilities.
 * @category Facades
 */
export interface TemperatureRange {
  /**
   * Highest settable temperature, in °C.
   */
  readonly max: number
  /**
   * Lowest settable temperature, in °C.
   */
  readonly min: number
}

// Keyed on the Home vocabulary because the Classic side already has a
// total bijection onto it (`operationModeFromClassic`): one table, both
// dialects, no second grouping to drift out of step.
const BOUNDS_KEY_BY_MODE: Record<
  HomeOperationMode,
  keyof AtaTemperatureBounds
> = {
  Automatic: 'automatic',
  Cool: 'coolDry',
  Dry: 'coolDry',
  Fan: 'heatFan',
  Heat: 'heatFan',
}

// A pair is a range when both ends are finite and the lower one is under
// the upper one. Nothing validates the payload a Classic unit is listed
// with, so the type's `number` is a promise the wire never made.
const toRange = (range: TemperatureRange): TemperatureRange | null => {
  const { max, min } = range
  return Number.isFinite(min) && Number.isFinite(max) && min < max
    ? range
    : null
}

/**
 * Resolves the bounds enforced for a Home operation mode.
 * @param bounds - The unit's three advertised intervals.
 * @param mode - The Home operation mode to resolve.
 * @returns The interval for that mode, or `null` when the mode is
 * outside the known vocabulary, or when the pair advertised for it is
 * no interval (an end missing or not finite, or the lower end not
 * under the upper one): the setpoint then passes through unclamped
 * rather than borrowing another mode's bounds, or being clamped to no
 * number at all.
 * @category Facades
 */
export const rangeForHomeMode = (
  bounds: AtaTemperatureBounds,
  mode: HomeOperationMode,
): TemperatureRange | null =>
  // A mode is a string among the table's OWN keys. Nothing validates
  // it on the wire: a plain read answers for every name an object
  // inherits (`constructor`, `toString`), and a value that is no
  // string is read as the key it coerces to (`['Heat']`), or throws.
  typeof mode === 'string' && Object.hasOwn(BOUNDS_KEY_BY_MODE, mode)
    ? toRange(bounds[BOUNDS_KEY_BY_MODE[mode]])
    : null
