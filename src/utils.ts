import type {
  ReportChartLineOptions,
  ReportChartPieOptions,
  ReportQuery,
} from './facades/index.ts'
import { ClassicLabelType } from './constants.ts'
import { Intl, Temporal } from './temporal.ts'
import {
  type ClassicOperationModeLogData,
  type ClassicReportData,
  type ClassicSetDeviceDataAtaInList,
  type Hour,
  type KeyOfClassicSetDeviceDataAtaNotInList,
  type Resolved,
  type Result,
  HOURS,
  ok,
} from './types/index.ts'

// API encodes year-month as YYYYMM integer (e.g., 202306 for June 2023)
const YEAR_MONTH_DIVISOR = 100

// 2024-01-01 was a Monday (ISO weekday 1), so UTC day N of Jan 2024 maps
// cleanly to weekday N.
const DAY_OF_WEEK_BASE_YEAR = 2024
const MONTH_NAME_BASE_YEAR = 2024

/**
 * Clamp a numeric value into the inclusive `[min, max]` range.
 *
 * Shared by every device facade (Classic ATA, Classic ATW, Home ATA)
 * that enforces target-temperature limits before sending updates to
 * their respective upstream APIs.
 * @param value - Candidate value, possibly outside the bounds.
 * @param range - Inclusive bounds.
 * @param range.max - Upper bound (inclusive).
 * @param range.min - Lower bound (inclusive).
 * @returns `value`, clamped to `[range.min, range.max]`.
 */
export const clampToRange = (
  value: number,
  range: { max: number; min: number },
): number => Math.min(Math.max(value, range.min), range.max)

/**
 * Rounds a value to the nearest multiple of a step, a tie going up.
 *
 * A unit holds a setpoint on its own step and nothing else: the ATA
 * facades of both dialects send it the setpoint a caller asked rounded
 * this way, where the unit left alone would drop the value (Classic)
 * or round it a minute later (Home).
 * @param value - Candidate value.
 * @param step - The step, strictly positive.
 * @returns The multiple of `step` nearest to `value`.
 */
export const roundToStep = (value: number, step: number): number =>
  Math.round(value / step) * step

/**
 * Projects a caller-local wall-clock datetime onto the UTC wall clock
 * the Classic wire stores. Malformed input throws, so a write fails
 * before any I/O; a local time a DST transition skips or repeats
 * resolves per Temporal's default disambiguation (`'compatible'`).
 * @param local - Zoneless ISO 8601 datetime, read as wall clock in
 * `timeZone`.
 * @param timeZone - IANA timezone the wall clock belongs to; the host's
 * zone when omitted.
 * @returns The same instant's UTC wall clock.
 */
export const toUtcWallClock = (
  local: string,
  timeZone?: string,
): Temporal.PlainDateTime =>
  Temporal.PlainDateTime.from(local)
    .toZonedDateTime(timeZone ?? Temporal.Now.timeZoneId())
    .withTimeZone('UTC')
    .toPlainDateTime()

/**
 * Projects a wall-clock datetime of a MELCloud wire onto the caller's
 * wall clock. The wire's clock is named at every call, the two wires
 * having one each: UTC on Classic, the unit's own on Home. An
 * unparseable value passes through verbatim — the same tolerance the
 * report query dates get: a read must never take a sync down.
 * @param wallClock - Zoneless ISO 8601 datetime, read as wall clock in
 * `zones.from`.
 * @param zones - The two clocks.
 * @param zones.from - IANA timezone the wire's wall clock belongs to.
 * @param zones.to - IANA timezone to project into; the host's zone when
 * omitted.
 * @returns The same instant's wall clock in `zones.to`.
 */
export const toZonedWallClock = (
  wallClock: string,
  {
    from,
    to = Temporal.Now.timeZoneId(),
  }: { from: string; to?: string | undefined },
): string => {
  try {
    return Temporal.PlainDateTime.from(wallClock)
      .toZonedDateTime(from)
      .withTimeZone(to)
      .toPlainDateTime()
      .toString()
  } catch {
    return wallClock
  }
}

// Both MELCloud wires stamp uninitialized datetimes with year 1, in
// either date dialect: wall clock (`0001-01-01T00:00:00`), the instant
// spelling (`0001-01-01T00:00:00Z`, live payload 2026-07-18) which
// `PlainDateTime.from` rejects — hence the two-dialect parse — or an
// offset spelling (`0001-01-01T00:00:00+01:00`) whose UTC conversion
// lands in year 0.
const UNINITIALIZED_YEAR = 1

const instantOf = (iso: string): Temporal.Instant | null => {
  try {
    return Temporal.Instant.from(iso)
  } catch {
    return null
  }
}

/**
 * Reads a zoneless wire datetime as the wall clock it spells.
 * @param iso - ISO 8601 datetime from the wire.
 * @returns The wall clock, or `null` for a value that is none.
 */
export const plainDateTimeOf = (iso: string): Temporal.PlainDateTime | null => {
  try {
    return Temporal.PlainDateTime.from(iso)
  } catch {
    return null
  }
}

/**
 * Whether a wire datetime is MELCloud's year-1 "never happened" marker,
 * in either date dialect and any offset spelling: the year is judged at
 * or below 1 on the UTC conversion, because an offset-shifted year-1
 * stamp lands in year 0 — a year no real MELCloud timestamp can reach.
 * An unparseable value is NOT the marker — the caller decides what to
 * do with garbage, this only recognizes the sentinel.
 * @param iso - ISO 8601 datetime from the wire.
 * @returns `true` for the year-1 sentinel, `false` otherwise.
 */
export const isUninitializedWireDate = (iso: string): boolean => {
  const year =
    instantOf(iso)?.toZonedDateTimeISO('UTC').year ?? plainDateTimeOf(iso)?.year
  return year !== undefined && year <= UNINITIALIZED_YEAR
}

/**
 * Projects a wire datetime onto its epoch instant, in milliseconds. An
 * offset-carrying value (`Z`, `+HH:MM`) is the instant it already
 * spells; a zoneless value is wall clock anchored in `timeZone`,
 * resolved per Temporal's default `'compatible'` disambiguation when a
 * DST transition skips or repeats it — a skipped wall clock moves
 * forward by the gap, a repeated one takes the earlier offset, or the
 * later one when `disambiguation` says so. An
 * unparseable value reads `null` — the library's "cannot say" marker,
 * chosen over `NaN` because these instants cross JSON boundaries and
 * `JSON.stringify` silently rewrites `NaN` to `null`; saying `null`
 * ourselves keeps both sides of the boundary identical.
 * @param value - ISO 8601 datetime from the wire.
 * @param timeZone - IANA timezone anchoring a zoneless value; the
 * host's zone when omitted.
 * @param disambiguation - Which instant a repeated wall clock reads:
 * the earlier one by default, the later one with `'later'`.
 * @returns The epoch instant in milliseconds, `null` when unparseable.
 */
export const toEpochMs = (
  value: string,
  timeZone?: string,
  disambiguation: 'compatible' | 'later' = 'compatible',
): number | null =>
  instantOf(value)?.epochMilliseconds ??
  plainDateTimeOf(value)?.toZonedDateTime(
    timeZone ?? Temporal.Now.timeZoneId(),
    { disambiguation },
  ).epochMilliseconds ??
  null

/**
 * Factory for a type guard that narrows a key to the own keys of `record`. Uses
 * `Object.hasOwn` so prototype-chain pollution cannot produce false positives.
 * @template T - Type of the record, whose keys the guard narrows to.
 * @param record - The record whose keys the returned guard recognises.
 * @returns A type guard checking own-key membership on `record`.
 */
export const createKeyGuard =
  <T extends object>(record: T) =>
  (key: PropertyKey): key is keyof T =>
    Object.hasOwn(record, key)

/**
 * Type guard that narrows away `null` and `undefined` — the group
 * state's "leave unchanged" sentinel and an absent field alike.
 * @template T - Type of the present value.
 * @param value - The value to test.
 * @returns Whether the value is present (neither `null` nor `undefined`).
 */
export const isValue = <T>(value: T | null | undefined): value is T =>
  value !== null && value !== undefined

/**
 * Maps ATA set-command keys to their corresponding list-data keys.
 */
export const fromSetToListAta: {
  readonly SetFanSpeed: 'FanSpeed'
  readonly VaneHorizontal: 'VaneHorizontalDirection'
  readonly VaneVertical: 'VaneVerticalDirection'
} = {
  SetFanSpeed: 'FanSpeed',
  VaneHorizontal: 'VaneHorizontalDirection',
  VaneVertical: 'VaneVerticalDirection',
} as const satisfies Record<
  KeyOfClassicSetDeviceDataAtaNotInList,
  keyof ClassicSetDeviceDataAtaInList
>

/**
 * Type guard for ATA set-command keys that differ from list-data keys.
 * @param key - The key to check.
 * @returns Whether the key is a set-command key not present in list data.
 */
export const isSetDeviceDataAtaNotInList: (
  key: PropertyKey,
) => key is KeyOfClassicSetDeviceDataAtaNotInList =
  createKeyGuard(fromSetToListAta)

/**
 * Maps ATA list-data keys to their corresponding set-command keys.
 */
export const fromListToSetAta: {
  readonly FanSpeed: 'SetFanSpeed'
  readonly VaneHorizontalDirection: 'VaneHorizontal'
  readonly VaneVerticalDirection: 'VaneVertical'
} = {
  FanSpeed: 'SetFanSpeed',
  VaneHorizontalDirection: 'VaneHorizontal',
  VaneVerticalDirection: 'VaneVertical',
} as const satisfies Record<
  keyof ClassicSetDeviceDataAtaInList,
  KeyOfClassicSetDeviceDataAtaNotInList
>

/**
 * Type guard for ATA list-data keys that map to different set-command keys.
 * @param key - The key to check.
 * @returns Whether the key is a list-data key with a different set-command key.
 */
export const isSetDeviceDataAtaInList: (
  key: PropertyKey,
) => key is keyof ClassicSetDeviceDataAtaInList =
  createKeyGuard(fromListToSetAta)

// Strategy map: transform raw API label formats into human-readable strings
// based on report granularity (day of week, month name, year-month, etc.)
const buildLabelFormatters = (
  locale: string | undefined,
): Record<ClassicLabelType, (label: string) => string> => {
  // Two formatters per chart read, allocated like the file's other label
  // helpers do: the polyfill's Temporal-aware `Intl` consumes
  // `Temporal.PlainDate` values directly, plain types format their own
  // calendar fields, so no `timeZone` option is involved.
  const formatters = {
    dayOfWeek: new Intl.DateTimeFormat(locale, { weekday: 'short' }),
    month: new Intl.DateTimeFormat(locale, { month: 'short' }),
  }
  return {
    [ClassicLabelType.dayOfWeek]: (label) =>
      formatters.dayOfWeek.format(
        new Temporal.PlainDate(DAY_OF_WEEK_BASE_YEAR, 1, Number(label)),
      ),
    [ClassicLabelType.month]: (label) =>
      formatters.month.format(
        new Temporal.PlainDate(MONTH_NAME_BASE_YEAR, Number(label), 1),
      ),
    [ClassicLabelType.monthOfYear]: (label): string => {
      const year = Math.floor(Number(label) / YEAR_MONTH_DIVISOR)
      const month = Number(label) % YEAR_MONTH_DIVISOR

      // Format month and year separately to preserve the "MMM yyyy" ordering
      // across locales; `Intl.DateTimeFormat` with both fields reorders (e.g.
      // ja → "yyyy年M月").
      const monthName = formatters.month.format(
        new Temporal.PlainDate(year, month, 1),
      )
      return `${monthName} ${String(year)}`
    },
    [ClassicLabelType.raw]: (label) => label,
    [ClassicLabelType.time]: (label) => label,
  }
}

/**
 * Format the raw axis labels of a Classic report for display, each
 * according to the report's label type: a day-of-week or month number
 * becomes its short name in `locale`, a `YYYYMM` integer reads
 * `MMM yyyy`, and raw and time labels pass through.
 * @param labels - Raw labels from the wire.
 * @param labelType - Label type of the report, which selects the
 * format.
 * @param locale - BCP-47 locale tag; the runtime locale when
 * `undefined`.
 * @returns The formatted labels, in the same order.
 */
export const formatLabels = (
  labels: readonly string[],
  labelType: ClassicLabelType,
  locale: string | undefined,
): string[] => {
  const formatters = buildLabelFormatters(locale)
  return labels.map((label) => formatters[labelType](label))
}

/**
 * Type-safe `Object.keys` that preserves the key type of the input object.
 * @template T - Type of the object, whose string keys the result keeps.
 * @param object - The object to extract keys from.
 * @returns The object's keys with their type preserved.
 */
export const typedKeys = <T extends Record<string, unknown>>(
  object: T,
): (string & keyof T)[] => Object.keys(object)

/* eslint-disable @typescript-eslint/promise-function-async -- the async
   spelling would then trip require-await (no await inside): the rule pair
   leaves no disable-free form, and this one named escape spares one at
   every call site */
/**
 * Identity through the microtask queue — the await target that lets a
 * method answer an async cross-dialect contract from synchronously
 * available data.
 * @template T - Resolved value type.
 * @param value - The synchronously available value.
 * @returns The value, once resolved.
 */
export const resolved = <T>(value: T): Promise<T> => Promise.resolve(value)
/* eslint-enable @typescript-eslint/promise-function-async -- end of
   `resolved` */

/**
 * The first value when every entry strictly equals it, `null` otherwise
 * (including the empty case) — the per-field divergence fold of an
 * aggregate: `null` is the mixed marker.
 * @template T - Folded value type.
 * @param values - Per-member values, `null` marking an absent one.
 * @returns The shared value, or `null` on divergence or emptiness.
 */
export const allEqual = <T>(values: readonly (T | null)[]): T | null => {
  const [first = null] = values
  return values.every((value) => value === first) ? first : null
}

/**
 * Copy of `values` without the keys whose value is `undefined`, so a
 * present-`undefined` key behaves exactly like an absent key in
 * downstream `Object.keys` emptiness guards and diff filters. Guards
 * update paths against plain-JS callers and TypeScript callers without
 * `exactOptionalPropertyTypes`, for whom present-`undefined` payloads
 * are representable.
 *
 * For plain string-keyed payload records only: like
 * {@link typedFromEntries}, the identity-typed overload is a boundary
 * concession — the copy is a fresh plain object, so prototypes and
 * symbol-keyed properties are not carried over.
 * @template T - Shape of the partial payload being normalised.
 * @param values - Partial payload, possibly holding `undefined` values.
 * @returns The normalised copy.
 */
export function omitUndefined<T extends object>(values: T): T
export function omitUndefined(
  values: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  )
}

/**
 * Type-safe `Object.fromEntries` that returns a properly typed object.
 * @template T - Object type assembled from the entries; each entry's value
 * must be assignable to one of `T`'s property value types.
 * @param entries - The key-value pairs to convert into an object.
 * @returns The constructed object.
 */
export function typedFromEntries<T extends Record<string, unknown>>(
  entries: Iterable<readonly [PropertyKey, T[keyof T]]>,
): T
export function typedFromEntries(
  entries: Iterable<readonly [PropertyKey, unknown]>,
): Record<string, unknown> {
  return Object.fromEntries(entries)
}

const getChartLineSeries = ({
  data,
  legend,
}: {
  data: readonly (readonly (number | null)[])[]
  legend: readonly (string | undefined)[]
}): { data: (number | null)[]; name: string }[] =>
  data
    .map((values, index) => ({
      // Copy so the returned mutable `data` does not alias the readonly
      // source; the public `ReportChartLineOptions.series[].data` is
      // typed as a mutable array and consumers may mutate in place.
      data: [...values],
      name: legend[index],
    }))
    .filter(
      (item): item is { data: (number | null)[]; name: string } =>
        item.name !== undefined,
    )

/**
 * Options for {@link getChartLineOptions}. Carried as an object so
 * `locale` stays an explicit, named, per-call argument (no global
 * mutable locale state).
 */
interface ChartLineFormatOptions {
  /**
   * Legend entries for each data series.
   */
  readonly legend: readonly (string | undefined)[]
  /**
   * Unit of measurement for the data.
   */
  readonly unit: string
  /**
   * BCP-47 locale tag for day-of-week and month-name labels. Defaults
   * to the runtime locale when omitted.
   */
  readonly locale?: string | undefined
}

/**
 * Transform raw API report data into structured line chart options
 * with formatted labels.
 * @param report - The raw report data from the Classic API.
 * @param report.Data - The data series arrays.
 * @param report.FromDate - The start date of the report period.
 * @param report.LabelType - The label format type determining how labels are
 * parsed.
 * @param report.Labels - The raw label strings from the Classic API.
 * @param report.ToDate - The end date of the report period.
 * @param options - Legend, unit, and locale for label formatting.
 * @param options.legend - Legend entries for each data series.
 * @param options.locale - BCP-47 locale tag; defaults to the runtime locale
 * when omitted.
 * @param options.unit - Unit of measurement for the data.
 * @returns Structured line chart options.
 */
export const getChartLineOptions = (
  {
    Data: data,
    FromDate: from,
    Labels: labels,
    LabelType: labelType,
    ToDate: to,
  }: ClassicReportData,
  { legend, locale, unit }: ChartLineFormatOptions,
): ReportChartLineOptions => ({
  from,
  labels: formatLabels(labels, labelType, locale),
  series: getChartLineSeries({ data, legend }),
  to,
  unit,
})

/**
 * Every hour of today up to and including `hour`, midnight first — the
 * fan-out the day-spanning hourly charts iterate.
 * @param hour - Last hour to include (usually the current hour).
 * @returns The hours `0..hour`.
 */
export const hoursUpTo = (hour: Hour): Hour[] =>
  HOURS.filter((candidate) => candidate <= hour)

/**
 * Merge consecutive one-hour line charts into one day-spanning chart:
 * labels and per-series samples concatenate in hour order (the legend
 * is identical across hours), bounds stretch from the first `from` to
 * the last `to`.
 * @param results - Per-hour results, midnight first.
 * @returns The merged chart, or the first hourly failure.
 */
export const mergeHourlyChartResults = (
  results: readonly Result<ReportChartLineOptions>[],
): Result<ReportChartLineOptions> => {
  const values: ReportChartLineOptions[] = []
  for (const result of results) {
    if (!result.ok) {
      return result
    }
    values.push(result.value)
  }
  const [first] = values
  const last = values.at(LAST)
  if (first === undefined || last === undefined) {
    return ok({ from: '', labels: [], series: [], to: '', unit: '' })
  }
  return ok({
    from: first.from,
    labels: values.flatMap(({ labels }) => labels),
    series: first.series.map((series, index) => ({
      data: values.flatMap((value) => value.series[index]?.data ?? []),
      name: series.name,
    })),
    to: last.to,
    unit: first.unit,
  })
}

// Index of a collection's last element for `Array#at`.
const LAST = -1

// Raw minute labels of the one-hour report endpoints span this bound.
const MAX_MINUTE_LABEL = 59

/**
 * Replace the raw minute labels (`0`-`59`) of a one-hour chart with
 * locale-formatted clock labels anchored on `hour`: the `Report/*`
 * hourly endpoints only carry bare minutes, which read ambiguously on
 * an axis (and inconsistently next to the Home charts' clock labels).
 * Non-minute labels pass through untouched.
 * @param options - Chart options carrying raw minute labels.
 * @param format - Label formatting inputs.
 * @param format.hour - Hour of today the minutes belong to.
 * @param format.locale - BCP-47 locale tag; defaults to the runtime locale.
 * @returns The options with clock labels.
 */
export const withMinuteClockLabels = (
  options: ReportChartLineOptions,
  { hour, locale }: { hour: Hour; locale?: string | undefined },
): ReportChartLineOptions => {
  const formatter = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  })
  return {
    ...options,
    labels: options.labels.map((label) => {
      const minute = Number(label)
      return Number.isSafeInteger(minute) &&
        minute >= 0 &&
        minute <= MAX_MINUTE_LABEL
        ? formatter.format(new Temporal.PlainTime(hour, minute))
        : label
    }),
  }
}

/**
 * Extend a merged day chart to midnight: the not-yet-elapsed hours get
 * their clock labels with blank samples, so the axis always spans the
 * whole day (parity with the Home full-day charts).
 * @param options - Merged chart covering midnight up to `afterHour`.
 * @param format - Padding inputs.
 * @param format.afterHour - Last hour the chart already covers.
 * @param format.locale - BCP-47 locale tag; defaults to the runtime locale.
 * @returns The options padded to a full-day axis.
 */
export const padHourlyChartToMidnight = (
  options: ReportChartLineOptions,
  { afterHour, locale }: { afterHour: Hour; locale?: string | undefined },
): ReportChartLineOptions => {
  const formatter = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  })
  const padLabels = HOURS.filter((hourOfDay) => hourOfDay > afterHour).flatMap(
    (hourOfDay) =>
      Array.from({ length: MAX_MINUTE_LABEL + 1 }, (_unused, minute) =>
        formatter.format(new Temporal.PlainTime(hourOfDay, minute)),
      ),
  )
  return {
    ...options,
    labels: [...options.labels, ...padLabels],
    series: options.series.map((series) => ({
      ...series,
      data: [...series.data, ...padLabels.map(() => null)],
    })),
  }
}

/**
 * Transform operation mode log data into structured pie chart options.
 * @param data - The operation mode log entries.
 * @param range - The resolved report date range (defaults applied).
 * @param range.from - The start date of the report period.
 * @param range.to - The end date of the report period.
 * @returns Structured pie chart options.
 */
export const getChartPieOptions = (
  data: ClassicOperationModeLogData,
  { from, to }: Resolved<ReportQuery>,
): ReportChartPieOptions => ({
  from,
  labels: data.map(({ Key: label }) => label),
  series: data.map(({ Value: value }) => value),
  to,
})
