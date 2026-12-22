import { z } from 'zod'

import type {
  ClassicBuildingID,
  ClassicEnergyDataAta,
  ClassicEnergyDataAtw,
  ClassicLoginData,
  HomeAtaDeviceCapabilities,
  HomeAtaDeviceData,
  HomeAtwDeviceCapabilities,
  HomeAtwDeviceData,
  HomeBuilding,
  HomeContext,
  HomeEnergyData,
  HomeEnergyReportData,
  HomeErrorLogEntry,
  HomeReportData,
  HomeTokenResponse,
  HomeUserContext,
  Hour,
} from '../types/index.ts'
import {
  ClassicDeviceType,
  ClassicLabelType,
  HomeDeviceType,
} from '../constants.ts'
import { ValidationError } from '../errors/index.ts'

// Runtime schemas for API boundaries where silent shape drift would hide
// behind later undefined-property errors. Scoped to payloads the SDK
// actually consumes fields from — the wire format carries many more
// keys that the compile-time types already document.

/**
 * Classic /Login/ClientLogin3 response.
 */
export const ClassicLoginDataSchema: z.ZodType<ClassicLoginData> =
  z.looseObject({
    ErrorId: z.number().nullable().optional(),
    LoginData: z
      .looseObject({ ContextKey: z.string(), Expiry: z.string() })
      .nullable(),
    LoginMinutes: z.number().nullable().optional(),
  })

/**
 * Home OIDC /connect/par response.
 */
export const HomeParResponseSchema: z.ZodType<{ request_uri: string }> =
  z.looseObject({ request_uri: z.string().min(1) })

/**
 * Home OIDC /connect/token response.
 */
export const HomeTokenResponseSchema: z.ZodType<HomeTokenResponse> =
  z.looseObject({
    access_token: z.string().min(1),
    expires_in: z.number(),
    id_token: z.string().optional(),
    refresh_token: z.string().optional(),
    scope: z.string(),
    token_type: z.literal('Bearer'),
  })

/**
 * What `HomeAPI` stores of its disconnected units: an instant by unit
 * id.
 */
export const HomeDisconnectionsSchema: z.ZodType<Record<string, string>> =
  z.record(z.string(), z.string())

// Home BFF /context response — the single top-level payload that drives
// user identity, building listing and device registry sync. Validating
// it up-front turns an "undefined is not iterable" crash deep inside
// the registry into an up-front error with a full field path.
const HomeDeviceSettingSchema = z.looseObject({
  name: z.string(),
  value: z.string(),
})

// Per-type capability schemas validate every documented field; the
// schemas stay `looseObject` so MELCloud can add new keys without
// breaking validation.
const HomeAtaCapabilitiesSchema: z.ZodType<HomeAtaDeviceCapabilities> =
  z.looseObject({
    hasAirDirection: z.boolean(),
    hasAutomaticFanSpeed: z.boolean(),
    hasAutoOperationMode: z.boolean(),
    hasCoolOperationMode: z.boolean(),
    hasDemandSideControl: z.boolean(),
    hasDryOperationMode: z.boolean(),
    hasEnergyConsumedMeter: z.boolean(),
    hasExtendedTemperatureRange: z.boolean(),
    hasHalfDegreeIncrements: z.boolean(),
    hasHeatOperationMode: z.boolean(),
    hasStandby: z.boolean(),
    hasSwing: z.boolean(),
    isLegacyDevice: z.boolean(),
    isMultiSplitSystem: z.boolean(),
    maxTempAutomatic: z.number(),
    maxTempCoolDry: z.number(),
    maxTempHeat: z.number(),
    minTempAutomatic: z.number(),
    minTempCoolDry: z.number(),
    minTempHeat: z.number(),
    numberOfFanSpeeds: z.number(),
    supportsWideVane: z.boolean(),
  })

const HomeAtwCapabilitiesSchema: z.ZodType<HomeAtwDeviceCapabilities> =
  z.looseObject({
    ftcModel: z.number(),
    hasBoiler: z.boolean(),
    hasDemandSideControl: z.boolean(),
    hasDualRoomTemperature: z.boolean(),
    hasEstimatedEnergyConsumption: z.boolean(),
    hasEstimatedEnergyProduction: z.boolean(),
    hasHalfDegrees: z.boolean(),
    hasHeatZone1: z.boolean(),
    hasHeatZone2: z.boolean(),
    hasHotWater: z.boolean(),
    hasMeasuredEnergyConsumption: z.boolean(),
    hasMeasuredEnergyProduction: z.boolean(),
    hasThermostatZone1: z.boolean(),
    hasThermostatZone2: z.boolean(),
    hasWirelessRemote: z.boolean(),
    hasZone2: z.boolean(),
    immersionHeaterCapacity: z.number(),
    maxHeatOutput: z.number(),
    maxImportPower: z.number(),
    maxSetTankTemperature: z.number(),
    maxSetTemperature: z.number(),
    minSetTankTemperature: z.number(),
    minSetTemperature: z.number(),
    refridgerentAddress: z.number(),
    temperatureIncrement: z.number(),
    temperatureIncrementOverride: z.string(),
    temperatureUnit: z.string(),
  })

// `frostProtection`/`overheatProtection` share one shape (active/enabled
// + min/max); `holidayMode` carries active/enabled plus a start/end
// window. Both are consumed by the SDK now, so both are validated.
const HomeProtectionSchema = z.looseObject({
  // `active` (is it currently kicking in) is absent on some units — live
  // ATW guests omit it — so it is optional; `enabled`/`min`/`max` are the
  // configuration and are always present.
  active: z.boolean().optional(),
  enabled: z.boolean(),
  max: z.number(),
  min: z.number(),
})

const HomeHolidayModeSchema = z.looseObject({
  active: z.boolean().optional(),
  enabled: z.boolean(),
  endDate: z.string(),
  startDate: z.string(),
})

const HomeDeviceCommonFields = {
  displayIcon: z.string(),
  frostProtection: HomeProtectionSchema.nullable(),
  givenDisplayName: z.string(),
  holidayMode: HomeHolidayModeSchema.nullable(),
  id: z.string(),
  isConnected: z.boolean(),
  isInError: z.boolean(),
  overheatProtection: HomeProtectionSchema.nullable(),
  rssi: z.number(),
  // Structural like `holidayMode`: the wire shape differs between ATA
  // and ATW units, power-off entries carry `null` for every setting
  // field, and the SDK does not consume schedule fields. Validating
  // the entries strictly took the whole /context down on legitimate
  // payloads (off-schedules), which read as "unauthenticated".
  schedule: z.array(z.looseObject({})),
  scheduleEnabled: z.boolean(),
  settings: z.array(HomeDeviceSettingSchema),
  timeZone: z.string(),
}

const HomeAtaDeviceDataSchema: z.ZodType<HomeAtaDeviceData> = z.looseObject({
  ...HomeDeviceCommonFields,
  capabilities: HomeAtaCapabilitiesSchema,
  connectedInterfaceIdentifier: z.string(),
  // A label, not a vocabulary: nothing reads it, and a closed literal
  // made the next adapter family a strict-schema drift that salvaged
  // the unit away and logged the drift on every /context fetch.
  connectedInterfaceType: z.string(),
  systemId: z.string().nullable(),
  unitSettings: z.looseObject({}).nullable(),
})

const HomeAtwDeviceDataSchema: z.ZodType<HomeAtwDeviceData> = z.looseObject({
  ...HomeDeviceCommonFields,
  capabilities: HomeAtwCapabilitiesSchema,
  ftcModel: z.string(),
  macAddress: z.string(),
})

const HomeBuildingSchema = z.looseObject({
  airToAirUnits: z.array(HomeAtaDeviceDataSchema),
  airToWaterUnits: z.array(HomeAtwDeviceDataSchema),
  id: z.string(),
  name: z.string(),
  timezone: z.string(),
})

/**
 * Home BFF /context response.
 */
export const HomeContextSchema: z.ZodType<HomeContext> = z.looseObject({
  buildings: z.array(HomeBuildingSchema),
  country: z.string(),
  email: z.string(),
  firstname: z.string(),
  guestBuildings: z.array(HomeBuildingSchema),
  id: z.string(),
  language: z.string(),
  lastname: z.string(),
  numberOfBuildingsAllowed: z.number(),
  numberOfDevicesAllowed: z.number(),
  numberOfGuestDevicesAllowed: z.number(),
  numberOfGuestUsersAllowedPerUnit: z.number(),
  scenes: z.array(z.looseObject({})),
})

/**
 * Identity slice of the /context response — parsed before the full
 * {@link HomeContextSchema} so a valid session is recognized even when
 * the device payload drifts. Device-schema failures must degrade the
 * registry, never the authentication state.
 */
export const HomeUserContextSchema: z.ZodType<HomeUserContext> = z.looseObject({
  email: z.string(),
  firstname: z.string(),
  id: z.string(),
  lastname: z.string(),
})

/**
 * Parse an array while dropping entries that fail `schema` instead of
 * failing the whole payload. Used by the salvage pass on `/context`:
 * one drifted device must degrade the registry by one unit, not hide
 * every building.
 * @template T - Type of an entry the element schema accepts.
 * @param schema - Element schema applied to each entry.
 * @returns Schema producing only the entries that validated.
 */
const lenientArray = <T>(schema: z.ZodType<T>): z.ZodType<T[]> =>
  z.array(z.unknown()).transform((entries) =>
    entries.flatMap((entry) => {
      const result = schema.safeParse(entry)
      return result.success ? [result.data] : []
    }),
  )

// Building envelopes stay strict on purpose: a malformed building
// signals payload-level breakage where silently dropping the building
// would unregister all of its devices — better to fail the salvage and
// keep the registry on its last known state.
const HomeResilientBuildingSchema: z.ZodType<HomeBuilding> = z.looseObject({
  airToAirUnits: lenientArray(HomeAtaDeviceDataSchema),
  airToWaterUnits: lenientArray(HomeAtwDeviceDataSchema),
  id: z.string(),
  name: z.string(),
  timezone: z.string(),
})

// A dropped entry names itself through its id, and an entry the
// per-type schema refuses somewhere else can still spell a usable `id` —
// the Home twin of `ClassicDeviceIdSchema`.
const HomeDeviceIdSchema = z.looseObject({ id: z.string() })

// The raw payload's unit entries by position, whatever else drifted: a
// list, a building or the payload itself that is not what the skeleton
// expects reads empty rather than failing the lookup, so a drifting
// container never hides the units of the others and the parse is TOTAL
// (the root `catch` is what lets `collectDroppedHomeUnits` never throw).
const HomeUnitListSkeletonSchema = z.array(z.unknown()).catch([])
const HomeBuildingSkeletonSchema = z
  .looseObject({
    airToAirUnits: HomeUnitListSkeletonSchema,
    airToWaterUnits: HomeUnitListSkeletonSchema,
  })
  .catch({ airToAirUnits: [], airToWaterUnits: [] })
const HomeContextSkeletonSchema = z
  .looseObject({
    buildings: z.array(HomeBuildingSkeletonSchema).catch([]),
    guestBuildings: z.array(HomeBuildingSkeletonSchema).catch([]),
  })
  .catch({ buildings: [], guestBuildings: [] })

const HOME_UNIT_LIST_TYPES = {
  airToAirUnits: HomeDeviceType.Ata,
  airToWaterUnits: HomeDeviceType.Atw,
} as const

type HomeBuildingListKey = 'buildings' | 'guestBuildings'

type HomeUnitListKey = keyof typeof HOME_UNIT_LIST_TYPES

interface HomeUnitLocation {
  readonly building: number
  readonly container: HomeBuildingListKey
  readonly index: number
  readonly list: HomeUnitListKey
}

/**
 * One `/context` unit the salvage parse prunes, read off the STRICT
 * refusal: `id` is salvaged loosely from the raw entry (`null` when the
 * wire did not spell one), `paths` are the refused paths RELATIVE to
 * the entry — the failing fields, never their values.
 */
export interface HomeDroppedUnit {
  readonly id: string | null
  readonly paths: readonly string[]
  readonly type: HomeDeviceType
}

const isHomeBuildingListKey = (
  key: PropertyKey | undefined,
): key is HomeBuildingListKey => key === 'buildings' || key === 'guestBuildings'

const isHomeUnitListKey = (
  key: PropertyKey | undefined,
): key is HomeUnitListKey =>
  typeof key === 'string' && Object.hasOwn(HOME_UNIT_LIST_TYPES, key)

// `buildings.<b>.airToAirUnits.<u>.<rest>`: the first four segments
// locate a unit, the rest is the entry-relative path.
const locateHomeUnit = (
  path: readonly PropertyKey[],
): { location: HomeUnitLocation; rest: readonly PropertyKey[] } | null => {
  const [container, building, list, index, ...rest] = path
  return typeof building === 'number' &&
    typeof index === 'number' &&
    isHomeBuildingListKey(container) &&
    isHomeUnitListKey(list)
    ? { location: { building, container, index, list }, rest }
    : null
}

// A refusal of the whole entry (it is not an object) has no field to
// name; the label says so instead of printing the root marker.
const describeEntryPath = (path: readonly PropertyKey[]): string =>
  path.length === 0 ? '(entry)' : path.map(String).join('.')

interface RefusedHomeUnit {
  readonly location: HomeUnitLocation
  readonly paths: Set<string>
}

const homeUnitKey = ({
  building,
  container,
  index,
  list,
}: HomeUnitLocation): string =>
  `${container}.${String(building)}.${list}.${String(index)}`

// The refused paths that fall under a unit entry, grouped by the entry
// they fall under and made relative to it, in payload order.
const groupRefusedHomeUnits = (error: z.ZodError): RefusedHomeUnit[] => {
  const units = new Map<string, RefusedHomeUnit>()
  for (const path of collectIssuePaths(error.issues)) {
    const located = locateHomeUnit(path)
    if (located === null) {
      continue
    }
    const key = homeUnitKey(located.location)
    const unit = units.get(key) ?? {
      location: located.location,
      paths: new Set<string>(),
    }
    unit.paths.add(describeEntryPath(located.rest))
    units.set(key, unit)
  }
  return units.values().toArray()
}

const salvageHomeUnitId = (
  skeleton: z.infer<typeof HomeContextSkeletonSchema>,
  { building, container, index, list }: HomeUnitLocation,
): string | null => {
  const entry = HomeDeviceIdSchema.safeParse(
    skeleton[container][building]?.[list][index],
  )
  return entry.success ? entry.data.id : null
}

/**
 * The `/context` units the salvage parse prunes, derived from the STRICT
 * refusal: both parses validate each unit against the same per-type
 * schema, so an entry refused under a unit path is exactly one the
 * salvage drops — read off the refusal rather than diffed against the
 * salvage's output, so the drift line is right even when the salvage
 * itself throws (building envelope drift), which the streak records too.
 * Each unit is named by the id salvaged loosely from its raw entry and
 * by its refused paths relative to the entry, each once; no received
 * value, like every other refusal message (the payload carries personal
 * data). Total: it never throws — the skeleton reads a payload that is
 * not even an object, or spells no building list, as having no entries,
 * so the drift line is written whatever shape the refusal took.
 * @param raw - The raw `/context` payload the strict schema refused.
 * @param error - The strict refusal.
 * @returns One entry per pruned unit, in payload order.
 */
export const collectDroppedHomeUnits = (
  raw: unknown,
  error: z.ZodError,
): HomeDroppedUnit[] => {
  const skeleton = HomeContextSkeletonSchema.parse(raw)
  return groupRefusedHomeUnits(error).map(({ location, paths }) => ({
    id: salvageHomeUnitId(skeleton, location),
    paths: [...paths],
    type: HOME_UNIT_LIST_TYPES[location.list],
  }))
}

/**
 * Salvage variant of {@link HomeContextSchema}, applied only after the
 * strict parse fails (the strict failure is logged with full paths).
 * Device entries are validated one by one so a single drifted unit
 * degrades the registry by exactly that unit, and unconsumed metadata
 * falls back to neutral defaults instead of failing the payload.
 */
export const HomeResilientContextSchema: z.ZodType<HomeContext> = z.looseObject(
  {
    buildings: z.array(HomeResilientBuildingSchema),
    country: z.string().catch(''),
    email: z.string(),
    firstname: z.string(),
    guestBuildings: z.array(HomeResilientBuildingSchema),
    id: z.string(),
    language: z.string().catch(''),
    lastname: z.string(),
    numberOfBuildingsAllowed: z.number().catch(0),
    numberOfDevicesAllowed: z.number().catch(0),
    numberOfGuestDevicesAllowed: z.number().catch(0),
    numberOfGuestUsersAllowedPerUnit: z.number().catch(0),
    scenes: z.array(z.looseObject({})).catch([]),
  },
)

// Home telemetry / report endpoints. Responses are consumed as arrays
// the SDK iterates downstream, so a malformed shape would surface as
// "undefined is not iterable" rather than a tractable error. Schemas
// bind to the canonical interfaces in `types/home.ts` so divergence
// becomes a compile-time error.
const HomeEnergyPointSchema = z.looseObject({
  time: z.string(),
  value: z.string(),
})

const HomeEnergyMeasureSchema = z.looseObject({
  deviceId: z.string().optional(),
  type: z.string(),
  values: z.array(HomeEnergyPointSchema),
})

/**
 * Home `/telemetry/telemetry/energy/{id}` and
 * `/telemetry/telemetry/actual/{id}` response shape. The energy endpoint
 * carries `deviceId` at the top level, the actual endpoint only on each measure
 * entry — both layouts share the same `measureData` format, so `deviceId` is
 * optional at either level rather than maintaining two parallel schemas.
 */
export const HomeEnergyDataSchema: z.ZodType<HomeEnergyData> = z.looseObject({
  deviceId: z.string().optional(),
  measureData: z.array(HomeEnergyMeasureSchema),
})

/* eslint-disable id-length -- match the wire format produced by the BFF */
const HomeReportPointSchema = z.looseObject({ x: z.string(), y: z.number() })

// A `null` sample is admitted here and not above: these datasets carry
// Chart.js's `spanGaps`, an option that only means something over one.
const HomeEnergyReportPointSchema = z.looseObject({
  x: z.string(),
  y: z.number().nullable(),
})
/* eslint-enable id-length -- end of the BFF point shapes */

const HomeEnergyReportDatasetSchema = z.looseObject({
  data: z.array(HomeEnergyReportPointSchema),
  id: z.string(),
})

const HomeReportDatasetSchema = z.looseObject({
  data: z.array(HomeReportPointSchema),
  id: z.string(),
  label: z.string(),
})

// Labelled comfort-graph annotations are ATW operation-mode bands;
// unlabelled ones (internal-temperatures) mark missing-data ranges.
const HomeReportAnnotationSchema = z.looseObject({
  label: z.string().optional(),
  xMax: z.string(),
  xMin: z.string(),
})

// The last pre-window sample per series; `value` is `null` (with a
// far-future `trigger` sentinel) when the series has no prior sample.
const HomeReportTriggerSchema = z.looseObject({
  measure: z.string(),
  trigger: z.string(),
  value: z.number().nullable(),
})

/**
 * Home /report/v1/{comfort-graph,internaltemperatures,trendsummary} response.
 */
export const HomeReportDataSchema: z.ZodType<HomeReportData> = z.looseObject({
  annotations: z.array(HomeReportAnnotationSchema).optional(),
  datasets: z.array(HomeReportDatasetSchema),
  from: z.string().optional(),
  previousTriggers: z.array(HomeReportTriggerSchema).optional(),
  // Shared by comfort-graph / internaltemperatures / trendsummary:
  // comfort-graph returns a numeric reportPeriod, the others a string.
  reportPeriod: z.union([z.number(), z.string()]),
  to: z.string().optional(),
})

/**
 * Home /report/v1/combined-energy report. Only the datasets are
 * validated — what the SDK reads — and every dataset alike, the
 * outdoor-temperature one included.
 */
export const HomeEnergyReportDataSchema: z.ZodType<HomeEnergyReportData> =
  z.looseObject({ datasets: z.array(HomeEnergyReportDatasetSchema) })

/**
 * Home /monitor/{ata,atw}unit/{id}/errorlog response (array of entries).
 */
export const HomeErrorLogEntryListSchema: z.ZodType<HomeErrorLogEntry[]> =
  z.array(
    z.looseObject({
      clearedTimestamp: z.string().nullable(),
      errorCode: z.string(),
      errorReason: z.string().nullable(),
      timestamp: z.string(),
    }),
  )

const MAX_HOUR = 23

/**
 * Integer hour of the day in 24-hour form (0 through 23).
 */
export const HourSchema: z.ZodType<Hour> = z.custom<Hour>(
  (value) =>
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_HOUR,
)

// The four Classic entity id brands are minted HERE, where the number
// enters from the wire, and nowhere else: a parsed id carries its brand
// through the wire types, the models and the registry indexes, so a
// floor id handed to a building lookup is a type error and no source
// ever stamps a brand on a plain number.

/**
 * A Classic area id as the wire spells it; parsing it mints the
 * {@link ClassicAreaID} brand.
 */
export const ClassicAreaIdSchema: z.core.$ZodBranded<z.ZodNumber, 'AreaID'> = z
  .number()
  .brand<'AreaID'>()

/**
 * A Classic building id as the wire spells it; parsing it mints the
 * {@link ClassicBuildingID} brand.
 */
export const ClassicBuildingIdSchema: z.core.$ZodBranded<
  z.ZodNumber,
  'BuildingID'
> = z.number().brand<'BuildingID'>()

/**
 * A Classic device id as the wire spells it; parsing it mints the
 * {@link ClassicDeviceID} brand.
 */
export const ClassicDeviceIdSchema: z.core.$ZodBranded<
  z.ZodNumber,
  'DeviceID'
> = z.number().brand<'DeviceID'>()

/**
 * A Classic floor id as the wire spells it; parsing it mints the
 * {@link ClassicFloorID} brand.
 */
export const ClassicFloorIdSchema: z.core.$ZodBranded<z.ZodNumber, 'FloorID'> =
  z.number().brand<'FloorID'>()

// Classic /User/ListDevices returns an array of building-with-structure
// envelopes. The registry iterates structure.Devices and expects every
// entry to carry a Type/DeviceID/DeviceName/Device triple. Validate the
// envelope shape plus that minimal device header — the per-device-type
// payload (Ata/Atw/Erv) stays on compile-time types because each schema
// would otherwise duplicate 300 LOC of field definitions.
// The header is split from `Type` so a rejected entry can say WHICH
// half of it failed. The two halves carry opposite verdicts — an
// unmodelled `Type` is a MELCloud model this SDK predates, answered by
// a release that adds it; a broken header is a wire regression on a
// device this SDK already models, answered by an issue against the
// payload — and the listing boundary reports them apart so a reader of
// a diagnostic report can tell which one happened.
const ClassicDeviceHeaderSchema = z.looseObject({
  AreaID: ClassicAreaIdSchema.nullable(),
  BuildingID: ClassicBuildingIdSchema,
  Device: z.looseObject({}),
  DeviceID: ClassicDeviceIdSchema,
  DeviceName: z.string(),
  FloorID: ClassicFloorIdSchema.nullable(),
})

const ClassicMinimalDeviceSchema = ClassicDeviceHeaderSchema.extend({
  Type: z.union([
    z.literal(ClassicDeviceType.Ata),
    z.literal(ClassicDeviceType.Atw),
    z.literal(ClassicDeviceType.Erv),
  ]),
})

// A dropped entry names itself through its id, and a header that fails
// somewhere else can still spell a usable `DeviceID` — the one field
// worth salvaging from an entry the minimal schema rejects.
const ClassicSalvagedDeviceIdSchema = z.looseObject({
  DeviceID: ClassicDeviceIdSchema,
})

/**
 * Why the listing boundary dropped one `/User/ListDevices` entry.
 *
 * `unmodelled-type` — the header is well-formed and `Type` is none of
 * the three values this SDK models: a MELCloud model newer than this
 * release. `malformed-header` — a field the registry reads is absent
 * or of the wrong type: a wire regression on a device this SDK does
 * model. The two call for different responses, so they are never
 * reported as one "dropped" verdict.
 */
export type ClassicDeviceDropReason = 'malformed-header' | 'unmodelled-type'

/**
 * One `/User/ListDevices` entry the listing boundary dropped.
 */
export interface ClassicDroppedDevice {
  /**
   * The entry's `DeviceID`, or `null` when the wire did not spell a
   * numeric one — the entry is still reported, unnamed.
   */
  readonly id: number | null
  /**
   * Which half of the minimal header the entry failed.
   */
  readonly reason: ClassicDeviceDropReason
}

/**
 * Inspects one `/User/ListDevices` entry — is it a device this SDK
 * models, with the header fields present and `Type` one of the three
 * known values? — and describes the drop when it is not. Dropping
 * silently is what made a wire regression and a genuinely new MELCloud
 * model indistinguishable downstream: both ended as a device pruned
 * from the registry with no trace of why.
 *
 * The REGISTRY sync is bulk: one call carries every building of the
 * account, so validating entries INSIDE the array would let one
 * unmodelled device invalidate every sibling — and since the enforced
 * post-auth sync propagates its failures, that reads as "cannot sign
 * in at all". (The other sync kind — the per-device merge that follows
 * a read or write response, `@classicUpdateDevice` and `getValues` —
 * never comes through here: it takes its type from the facade of an
 * already-modelled device and revisits no listing.)
 * The entries are therefore filtered at the boundary instead
 * (`ClassicAPI`'s listing), which is also what the registry relies on:
 * it builds a model per entry with no runtime guard of its own.
 * @param device - One raw listing entry.
 * @returns `null` when the entry is modelled, else its drop record.
 */
export const inspectClassicListingEntry = (
  device: unknown,
): ClassicDroppedDevice | null => {
  if (ClassicMinimalDeviceSchema.safeParse(device).success) {
    return null
  }
  const id = ClassicSalvagedDeviceIdSchema.safeParse(device)
  return {
    id: id.success ? id.data.DeviceID : null,
    reason: ClassicDeviceHeaderSchema.safeParse(device).success
      ? 'unmodelled-type'
      : 'malformed-header',
  }
}

// Entries stay unvalidated INSIDE the array for the reason above; the
// boundary filter re-establishes the guarantee for what survives.
const ClassicDeviceListSchema = z.array(z.unknown())

const ClassicMinimalAreaSchema = z.looseObject({
  BuildingId: ClassicBuildingIdSchema,
  Devices: ClassicDeviceListSchema,
  FloorId: ClassicFloorIdSchema.nullable(),
  ID: ClassicAreaIdSchema,
})

const ClassicFloorSchema = z.looseObject({
  Areas: z.array(ClassicMinimalAreaSchema),
  BuildingId: ClassicBuildingIdSchema,
  Devices: ClassicDeviceListSchema,
  ID: ClassicFloorIdSchema,
})

const ClassicBuildingStructureSchema = z.looseObject({
  Areas: z.array(ClassicMinimalAreaSchema),
  Devices: ClassicDeviceListSchema,
  Floors: z.array(ClassicFloorSchema),
})

/**
 * Minimal shape the {@link ClassicBuildingListSchema} guarantees on success.
 */
interface ClassicBuildingListEntry {
  readonly ID: ClassicBuildingID
  readonly Name: string
  readonly Structure: unknown
}

/**
 * Classic `/User/ListDevices` response envelope. Narrower than the full
 * `ClassicBuildingWithStructure` compile-time contract — only the fields the
 * registry actually reads are validated: `ID`, `Name` and
 * `Structure.{Areas, Devices, Floors}` on the building, and the id fields
 * of every floor and area, where their brands are minted — their `Name`
 * stays an unchecked passthrough, so a label oddity cannot refuse an
 * account's listing. Callers still bind the compile-time type at the use
 * site.
 */
export const ClassicBuildingListSchema: z.ZodType<ClassicBuildingListEntry[]> =
  z.array(
    z.looseObject({
      ID: ClassicBuildingIdSchema,
      Name: z.string(),
      Structure: ClassicBuildingStructureSchema,
    }),
  )

// Classic /EnergyCost/Report returns one flat numeric payload per
// device type. Consumers feed the totals and hourly buckets straight
// into energy/power/COP arithmetic, so a missing or non-numeric field
// would otherwise propagate as a silent NaN instead of a traceable
// ValidationError. `z.number()` already rejects NaN and ±Infinity, so
// every validated field is guaranteed finite.

/**
 * Classic `EnergyCost/Report` bucket label type (numeric on this endpoint).
 */
const ClassicLabelTypeSchema = z.union([
  z.literal(ClassicLabelType.time),
  z.literal(ClassicLabelType.raw),
  z.literal(ClassicLabelType.month),
  z.literal(ClassicLabelType.monthOfYear),
  z.literal(ClassicLabelType.dayOfWeek),
])

/**
 * Classic `/EnergyCost/Report` response for an ATA (air-to-air) device.
 */
export const ClassicEnergyDataAtaSchema: z.ZodType<ClassicEnergyDataAta> =
  z.looseObject({
    Auto: z.array(z.number()),
    Cooling: z.array(z.number()),
    Dry: z.array(z.number()),
    Fan: z.array(z.number()),
    Heating: z.array(z.number()),
    Labels: z.array(z.number()),
    LabelType: ClassicLabelTypeSchema,
    Other: z.array(z.number()),
    TotalAutoConsumed: z.number(),
    TotalCoolingConsumed: z.number(),
    TotalDryConsumed: z.number(),
    TotalFanConsumed: z.number(),
    TotalHeatingConsumed: z.number(),
    TotalOtherConsumed: z.number(),
    UsageDisclaimerPercentages: z.string(),
  })

/**
 * Classic `/EnergyCost/Report` response for an ATW (air-to-water) device.
 * Idle periods report `null` CoP entries (live payload, 2026-07-17) —
 * consumers already coerce them to 0 through `Number(...)` tolerance.
 * The consumed/produced bucket arrays report plain zeros when idle
 * (live payload, 2026-07-18).
 */
export const ClassicEnergyDataAtwSchema: z.ZodType<ClassicEnergyDataAtw> =
  z.looseObject({
    Cooling: z.array(z.number()),
    CoP: z.array(z.number().nullable()),
    Heating: z.array(z.number()),
    HotWater: z.array(z.number()),
    Labels: z.array(z.number()),
    LabelType: ClassicLabelTypeSchema,
    ProducedCooling: z.array(z.number()),
    ProducedHeating: z.array(z.number()),
    ProducedHotWater: z.array(z.number()),
    TotalCoolingConsumed: z.number(),
    TotalCoolingProduced: z.number(),
    TotalHeatingConsumed: z.number(),
    TotalHeatingProduced: z.number(),
    TotalHotWaterConsumed: z.number(),
    TotalHotWaterProduced: z.number(),
  })

/**
 * Classic `/EnergyCost/Report` response for any energy-capable device
 * type. ATA and ATW are the only shapes MELCloud can return (ERV maps
 * to `energy: never` in `DeviceDataMapping`), and the two shapes are
 * disjoint, so a plain union resolves unambiguously.
 */
export const ClassicEnergyDataSchema: z.ZodType<
  ClassicEnergyDataAta | ClassicEnergyDataAtw
> = z.union([ClassicEnergyDataAtaSchema, ClassicEnergyDataAtwSchema])

const describeIssuePath = (path: readonly PropertyKey[]): string => {
  const label = path.map(String).join('.')
  return label === '' ? '(root)' : label
}

// The branch with the fewest issues, the first on a tie: the one the
// payload came closest to.
const closestBranch = (
  branches: readonly (readonly z.core.$ZodIssue[])[],
): readonly z.core.$ZodIssue[] => {
  let closest: readonly z.core.$ZodIssue[] = []
  for (const branch of branches) {
    if (closest.length === 0 || branch.length < closest.length) {
      closest = branch
    }
  }
  return closest
}

// A refused union holds one issue list per branch, and its own path
// names only the container: `(root)` for the energy report, whose two
// shapes are a top-level union. The closest branch's paths say where
// the payload diverged.
const collectIssuePaths = (
  issues: readonly z.core.$ZodIssue[],
  prefix: readonly PropertyKey[] = [],
): (readonly PropertyKey[])[] =>
  issues.flatMap((issue) => {
    const path = [...prefix, ...issue.path]
    const branch =
      issue.code === 'invalid_union' ? closestBranch(issue.errors) : []
    return branch.length === 0 ? [path] : collectIssuePaths(branch, path)
  })

/**
 * The paths a payload was refused at, each once — for a refused union,
 * the paths of its closest branch. No received value: this is what a
 * message and a streak's identity may carry when the payload holds
 * credentials or personal data.
 * @param error - The refusal.
 * @returns The failing paths, joined.
 */
export const describeRefusedPaths = (error: z.ZodError): string =>
  [
    ...new Set(
      collectIssuePaths(error.issues).map((path) => describeIssuePath(path)),
    ),
  ].join(', ')

/**
 * Parse `data` against `schema`; throw {@link ValidationError} on
 * mismatch. The message names each failing path once — for a refused
 * union, the paths of its closest branch; the full issue list stays in
 * the ZodError `cause`, so a logged error prints it once. No
 * received value is named: the login, token and `/context` payloads
 * carry credentials and personal data.
 * @template T - Type the schema parses the data into.
 * @param schema - Zod schema to validate against.
 * @param data - Untrusted data from an upstream API response.
 * @param context - Short label surfaced in the thrown error message.
 * @returns The parsed, typed data.
 * @throws A {@link ValidationError} whose `cause` is the underlying ZodError.
 */
export const parseOrThrow = <T>(
  schema: z.ZodType<T>,
  data: unknown,
  context: string,
): T => {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new ValidationError(
      `Invalid API response shape (${context}): ${describeRefusedPaths(result.error)}`,
      { cause: result.error, context },
    )
  }
  return result.data
}
