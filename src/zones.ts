// The zone list the two MELCloud accounts make together: which of their
// buildings are one house, how the list is ordered and named, and the
// value each zone is addressed by. Pure functions over the registries'
// zone shapes, types imported alone, so a browser bundle can hold them.
//
// The rule is stated here since a second host applies it (the Claude
// connector, beside the Homey app): two copies of it would list one
// house twice in one place and once in the other.

import type {
  ClassicAreaZone,
  ClassicBuildingZone,
  ClassicDeviceZone,
  ClassicFloorZone,
  ClassicZone,
  HomeBuildingZone,
  HomeDeviceZone,
} from './types/index.ts'

interface NamedZone {
  readonly model: string
  readonly name: string
}

/**
 * Everything the zone list can hold, at any level: a Classic zone, a
 * Home building or device, or a merged house.
 * @category Facades
 */
export type ListedZone =
  ClassicZone | HomeBuildingZone | HomeDeviceZone | MergedBuildingZone

/**
 * A house both accounts list under one name, as a flat list or a stored
 * selection carries it: read and written as one group
 * ({@link toMergedItem}).
 * @category Facades
 */
export interface MergedBuildingItem {
  readonly buildingName: string
  /**
   * The two buildings' ids joined by an underscore, the Classic one
   * first.
   */
  readonly id: string
  readonly level: 0
  readonly model: 'mergedBuildings'
  readonly name: string
}

/**
 * A house both accounts list under one name, as the zone list holds it:
 * ONE entry over every unit and zone of its two buildings
 * ({@link mergeSameNameBuildings}).
 * @category Facades
 */
export interface MergedBuildingZone extends MergedBuildingItem {
  readonly areas: readonly ClassicAreaZone[]
  readonly devices: readonly (ClassicDeviceZone | HomeDeviceZone)[]
  readonly floors: readonly ClassicFloorZone[]
}

/**
 * The two buildings of a house both accounts list under one name.
 * @category Facades
 */
export interface SameNamePair {
  readonly classic: ClassicBuildingZone
  readonly home: HomeBuildingZone
}

/**
 * What the zone list holds at its top level: a Classic building, its
 * subzones nested; a Home building or one of its devices, flat, every
 * Home entry naming its building; a merged house, its units and zones
 * nested.
 * @category Facades
 */
export type TopLevelZone =
  ClassicBuildingZone | HomeBuildingZone | HomeDeviceZone | MergedBuildingZone

/**
 * The key two buildings share when they are the same house: the name
 * trimmed and composed alike (NFC). Letter case still tells two apart.
 * @param name - A building's name.
 * @returns The key that name is compared under.
 * @category Facades
 */
export const toBuildingKey = (name: string): string =>
  name.trim().normalize('NFC')

const getBuildingKey = (zone: TopLevelZone): string =>
  toBuildingKey(zone.model === 'buildings' ? zone.name : zone.buildingName)

/**
 * Both accounts' top-level zones as one list, sorted by building name,
 * the same house's buildings comparing equal. The sort is stable, so
 * each Home building keeps its own devices right behind it, in the
 * order the registry lists them, and a house's buildings keep the order
 * they came in.
 * @param zones - The top-level zones of both accounts.
 * @returns A sorted copy.
 * @category Facades
 */
export const sortByBuilding = (
  zones: readonly TopLevelZone[],
): TopLevelZone[] =>
  zones.toSorted((zone, other) =>
    getBuildingKey(zone).localeCompare(getBuildingKey(other)),
  )

// The account tags, spelled the same in every language.
const ACCOUNT_TAGS: ReadonlyMap<string, string> = new Map([
  ['buildings', '[Classic]'],
  ['homeBuildings', '[Home]'],
])

const getBuildingKeys = (
  zones: readonly NamedZone[],
  model: string,
): Set<string> =>
  new Set(
    zones
      .filter((zone) => zone.model === model)
      .map(({ name }) => toBuildingKey(name)),
  )

/**
 * Display copies of a list that spans both accounts: a building whose
 * name the other account's buildings hold too takes its own account's
 * tag (`Name [Classic]`, `Name [Home]`), so the two stop reading alike.
 * Only the name moves, trimmed: ids, models, nested subzones and devices
 * stay as they are, and so does the input. A list sorted by building is
 * tagged AFTER {@link sortByBuilding}, which keys on the untagged names.
 * @template T - What the list holds: anything with a model and a name.
 * @param zones - A list over both accounts, nested or flat.
 * @returns The list, the buildings both accounts name alike tagged.
 * @category Facades
 */
export const tagSameNameBuildings = <
  T extends { readonly model: string; readonly name: string },
>(
  zones: readonly T[],
): T[] => {
  const classicKeys = getBuildingKeys(zones, 'buildings')
  const homeKeys = getBuildingKeys(zones, 'homeBuildings')
  return zones.map((zone) => {
    const tag = ACCOUNT_TAGS.get(zone.model)
    const key = toBuildingKey(zone.name)
    return tag !== undefined && classicKeys.has(key) && homeKeys.has(key)
      ? { ...zone, name: `${zone.name.trim()} ${tag}` }
      : zone
  })
}

// Each name's one building on a side, `null` for a name that side holds
// twice or more.
const toUniqueByKey = <T extends NamedZone>(
  zones: readonly T[],
): Map<string, T | null> => {
  const unique = new Map<string, T | null>()
  for (const zone of zones) {
    const key = toBuildingKey(zone.name)
    unique.set(key, unique.has(key) ? null : zone)
  }
  return unique
}

/**
 * The houses both accounts list under one name: a name held by exactly
 * one building on each side, under {@link toBuildingKey}. A name either
 * account holds twice pairs nothing, since a merged house joins one
 * building per account.
 * @param zones - The top-level zones of both accounts.
 * @returns One pair per such house, in the Classic buildings' order.
 * @category Facades
 */
export const pairSameNameBuildings = (
  zones: readonly TopLevelZone[],
): SameNamePair[] => {
  const classics = toUniqueByKey(
    zones.filter((zone) => zone.model === 'buildings'),
  )
  const homes = toUniqueByKey(
    zones.filter((zone) => zone.model === 'homeBuildings'),
  )
  const pairs: SameNamePair[] = []
  for (const [key, classic] of classics) {
    const home = homes.get(key) ?? null
    if (classic !== null && home !== null) {
      pairs.push({ classic, home })
    }
  }
  return pairs
}

/**
 * The merged house of a pair, as one flat item: its id joins the two
 * buildings' ids, and it sorts and reads under the Classic building's
 * name, trimmed like every name a flat list shows.
 * @param pair - The two buildings of the house.
 * @param pair.classic - Its MELCloud Classic building.
 * @param pair.home - Its MELCloud Home building.
 * @returns The house's item.
 * @category Facades
 */
export const toMergedItem = ({
  classic,
  home,
}: SameNamePair): MergedBuildingItem => ({
  buildingName: classic.name.trim(),
  id: `${String(classic.id)}_${home.id}`,
  level: 0,
  model: 'mergedBuildings',
  name: classic.name.trim(),
})

const byName = (zone: NamedZone, other: NamedZone): number =>
  zone.name.localeCompare(other.name)

// The house over everything its two buildings hold: the units of both
// accounts in one list, in name order, then the Classic areas and floors.
const toMergedBuilding = (
  pair: SameNamePair,
  homeDevices: readonly HomeDeviceZone[],
): MergedBuildingZone => ({
  ...toMergedItem(pair),
  areas: pair.classic.areas,
  devices: [...pair.classic.devices, ...homeDevices].toSorted(byName),
  floors: pair.classic.floors,
})

const isHomeDevice = (zone: TopLevelZone): zone is HomeDeviceZone =>
  zone.model === 'homeDevices'

/**
 * The list with each house both accounts list under one name as ONE
 * entry: its two buildings, and the Home one's devices, give way to the
 * merged house, which holds them all. The houses come last, in the
 * Classic buildings' order: {@link sortByBuilding} places them among the
 * other buildings by name. Every unit and zone stays addressable on its
 * own.
 * @param zones - The top-level zones of both accounts.
 * @returns The list, each such house merged.
 * @category Facades
 */
export const mergeSameNameBuildings = (
  zones: readonly TopLevelZone[],
): TopLevelZone[] => {
  const houses = new Map(
    pairSameNameBuildings(zones).map((pair) => [
      toBuildingKey(pair.classic.name),
      pair,
    ]),
  )
  const homeDevices = zones.filter((zone) => isHomeDevice(zone))
  return [
    ...zones.filter((zone) => !houses.has(getBuildingKey(zone))),
    ...[...houses].map(([key, pair]) =>
      toMergedBuilding(
        pair,
        homeDevices.filter((device) => getBuildingKey(device) === key),
      ),
    ),
  ]
}

/**
 * What a listed zone holds one level down: its devices, then its areas,
 * then its floors. Only Classic zones and merged houses nest: a Home
 * entry carries none of those keys, so a walk bottoms out on it.
 * @param zone - A zone of the list, at any level.
 * @returns Its subzones, none for a zone that holds none.
 * @category Facades
 */
export const getSubzones = (
  zone: ListedZone,
): (ClassicZone | HomeDeviceZone)[] => [
  ...('devices' in zone ? zone.devices : []),
  ...('areas' in zone ? zone.areas : []),
  ...('floors' in zone ? zone.floors : []),
]

/**
 * The value a zone is addressed by across both accounts: its model, an
 * underscore, its id (`buildings_1`, `homeDevices_<guid>`). It is what a
 * picker option carries and what a host resolves back to a facade.
 * @param id - The zone's id in its registry.
 * @param model - The collection that holds it in its registry:
 * `buildings`, `floors`, `homeDevices` and so on.
 * @returns The zone's value.
 * @category Facades
 */
export const getZoneId = (id: number | string, model: string): string =>
  `${model}_${String(id)}`

/**
 * The value of a pair's merged house,
 * `mergedBuildings_<classicId>_<homeId>`. A host resolves it by looking
 * the whole value up among the pairs its registries hold now, never by
 * splitting it: both halves are ids, and a Home id may hold underscores.
 * @param pair - The two buildings of the house.
 * @returns The house's value.
 * @category Facades
 */
export const toMergedValue = (pair: SameNamePair): string => {
  const { id, model } = toMergedItem(pair)
  return getZoneId(id, model)
}

// A Home id is a string that may itself hold underscores, so a Home
// value is told by its fixed prefix and stripped of it, never split on
// `_`, which would cut such an id short.
const HOME_DEVICE_VALUE_PREFIX = 'homeDevices_'

/**
 * Whether a value addresses a Home device.
 * @param value - A zone's value.
 * @returns `true` for a Home device's value.
 * @category Facades
 */
export const isHomeDeviceValue = (value: string): boolean =>
  value.startsWith(HOME_DEVICE_VALUE_PREFIX)

/**
 * The id of the Home device a value addresses, underscores kept.
 * @param value - A value {@link isHomeDeviceValue} accepts.
 * @returns The device's id in the Home registry.
 * @category Facades
 */
export const getHomeDeviceId = (value: string): string =>
  value.slice(HOME_DEVICE_VALUE_PREFIX.length)

const HOME_BUILDING_VALUE_PREFIX = 'homeBuildings_'

/**
 * Whether a value addresses a Home building.
 * @param value - A zone's value.
 * @returns `true` for a Home building's value.
 * @category Facades
 */
export const isHomeBuildingValue = (value: string): boolean =>
  value.startsWith(HOME_BUILDING_VALUE_PREFIX)

/**
 * The id of the Home building a value addresses, underscores kept.
 * @param value - A value {@link isHomeBuildingValue} accepts.
 * @returns The building's id in the Home registry.
 * @category Facades
 */
export const getHomeBuildingId = (value: string): string =>
  value.slice(HOME_BUILDING_VALUE_PREFIX.length)

/**
 * Whether a value addresses a merged house. Its two ids are not read off
 * it: see {@link toMergedValue}.
 * @param value - A zone's value.
 * @returns `true` for a merged house's value.
 * @category Facades
 */
export const isMergedBuildingValue = (value: string): boolean =>
  value.startsWith('mergedBuildings_')
