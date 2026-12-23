import type { ClassicOperationMode } from '../constants.ts'
import type { ClassicListDeviceDataAta } from '../types/index.ts'
import {
  type HomeOperationMode,
  operationModeFromClassic,
} from '../enum-mappings.ts'
import {
  type TemperatureRange,
  rangeForHomeMode,
} from '../temperature-range.ts'
import { allEqual, clampToRange, roundToStep } from '../utils.ts'

// What an air-to-air setpoint becomes on its way to the unit, for both
// APIs. SDK-internal: the facades read it, no entry point publishes
// it, so the grid can move without a signature moving with it.

// Half-degree units advertise it; the rest step by a whole degree.
const HALF_DEGREE_STEP = 0.5
const WHOLE_DEGREE_STEP = 1

/**
 * The setpoint step of an ATA unit, from the half-degree capability
 * both APIs advertise: Classic as `HasHalfDegreeIncrements`, Home as
 * `hasHalfDegreeIncrements`.
 * @param hasHalfDegreeIncrements - The unit's advertised capability.
 * @returns `0.5` on a half-degree unit, `1` otherwise.
 */
export const ataTemperatureStep = (hasHalfDegreeIncrements: boolean): number =>
  hasHalfDegreeIncrements ? HALF_DEGREE_STEP : WHOLE_DEGREE_STEP

/**
 * The setpoint an ATA write carries for the one a caller asked: on the
 * half degree, a tie going up, then within the bounds given.
 *
 * A unit holds a setpoint on its own step and nothing else (a Classic
 * unit DROPS a value off it and keeps the previous one), and every such
 * step lies on the half degree. The grid is the half degree for every
 * unit, a whole-degree one included: none could be measured, and a host
 * that computes its own targets on half degrees would read a
 * whole-degree rounding as a change made by hand.
 * @param value - The setpoint asked, in °C.
 * @param range - The bounds to hold it within, or `null` for none (a
 * mode outside the known vocabulary, a pair that is no interval, a
 * group whose units share no range).
 * @returns The setpoint to send.
 */
export const toAtaSetpoint = (
  value: number,
  range: TemperatureRange | null,
): number => {
  const rounded = roundToStep(value, HALF_DEGREE_STEP)
  return range === null ? rounded : clampToRange(rounded, range)
}

/**
 * The bounds a Classic ATA unit advertises for an operation mode, read
 * off its listed payload: the one reading the unit facade and a zone
 * share.
 * @param data - The unit's listed payload.
 * @param mode - The operation mode to resolve, in either vocabulary.
 * @returns The interval, or `null` where the unit advertises none for
 * that mode.
 */
export const classicAtaRange = (
  data: ClassicListDeviceDataAta,
  mode: ClassicOperationMode | HomeOperationMode,
): TemperatureRange | null =>
  rangeForHomeMode(
    {
      automatic: { max: data.MaxTempAutomatic, min: data.MinTempAutomatic },
      coolDry: { max: data.MaxTempCoolDry, min: data.MinTempCoolDry },
      heatFan: { max: data.MaxTempHeat, min: data.MinTempHeat },
    },
    typeof mode === 'number' ? operationModeFromClassic[mode] : mode,
  )

/**
 * The range a group answers for its units: theirs where every one of
 * them resolves the same interval, `null` otherwise, the mixed marker
 * of the group state. A group is sent ONE setpoint, so a range speaks
 * for it only if it is every unit's: units that disagree, one that
 * resolves none, or no unit at all, and the group answers none.
 * @param ranges - One resolved range per unit, or per group of a
 * combination; `null` where it resolved none.
 * @returns The shared interval, or `null`.
 */
export const sharedRange = (
  ranges: readonly (TemperatureRange | null)[],
): TemperatureRange | null => {
  const max = allEqual(ranges.map((range) => range?.max ?? null))
  const min = allEqual(ranges.map((range) => range?.min ?? null))
  return max === null || min === null ? null : { max, min }
}
