import type { HomeDeviceType } from '../constants.ts'
import type { Temporal } from '../temporal.ts'
import type {
  HomeAtaDeviceData,
  HomeAtwDeviceData,
  HomeBuildingRef,
  HomeDeviceData,
  HomeDeviceZone,
  HomeFlatZone,
} from '../types/index.ts'
import { type HomeConnectivityTransition, HomeDevice } from './home-device.ts'

/**
 * Devices of one `/context` building sharing a connection type — the
 * account-level grouping the registry derives from its devices.
 * @category Entities
 */
export interface HomeBuildingDevices {
  readonly devices: HomeDevice[]
  readonly id: string
  readonly name: string
}

/**
 * One connectivity edge a sync crossed, with the unit that crossed it —
 * what {@link HomeRegistry.syncDevices} hands back for the API client
 * to log.
 * @category Entities
 */
export interface HomeConnectivityEvent {
  readonly transition: HomeConnectivityTransition
  readonly unit: HomeDevice
}

/**
 * Home device with its type, ownership origin and source building, as extracted
 * from building units.
 * @internal
 */
export interface TypedHomeDeviceData {
  readonly building: HomeBuildingRef
  readonly device: HomeDeviceData
  readonly isOwner: boolean
  readonly type: HomeDeviceType
}

const toConnectivityEvent = (
  unit: HomeDevice,
  transition: HomeConnectivityTransition | null,
): HomeConnectivityEvent | null =>
  transition === null ? null : { transition, unit }

/**
 * Lightweight device registry for the Home API.
 * Maintains stable model references across syncs using upsert + prune.
 * @category Entities
 */
export class HomeRegistry {
  readonly #devices = new Map<string, HomeDevice>()

  /**
   * Groups devices by their source building, name-sorted like the
   * Classic registry's zone tree; devices keep registry order within a
   * building (an upsert keeps a known device's position, new devices
   * append).
   * @param params - Optional filter.
   * @param params.type - Connection-type discriminator; omitted merges
   * both connection types per building.
   * @returns One entry per building that holds at least one such device.
   */
  public getBuildings(
    params: { type?: HomeDeviceType | undefined } = {},
  ): HomeBuildingDevices[] {
    const { type } = params
    const buildings = new Map<string, HomeBuildingDevices>()
    const devices =
      type === undefined ? this.getDevices() : this.getDevicesByType(type)
    for (const device of devices) {
      const { id, name } = device.building
      const building = buildings.get(id) ?? { devices: [], id, name }
      building.devices.push(device)
      buildings.set(id, building)
    }
    return buildings
      .values()
      .toArray()
      .toSorted((left, right) => left.name.localeCompare(right.name))
  }

  /**
   * Returns the device with the given id, or `undefined` when no such device is
   * registered.
   * @param id - Device identifier.
   * @returns The device, or `undefined`.
   */
  public getById(id: string): HomeDevice | undefined {
    return this.#devices.get(id)
  }

  /**
   * Returns every device currently held in the registry.
   * @returns All devices.
   */
  public getDevices(): HomeDevice[] {
    return this.#devices.values().toArray()
  }

  /**
   * Returns every device whose connection type matches the given Ata / Atw
   * discriminator, narrowed to the matching payload variant.
   * @param type - Connection-type discriminator.
   * @returns The matching devices.
   */
  public getDevicesByType(
    type: typeof HomeDeviceType.Ata,
  ): HomeDevice<HomeAtaDeviceData>[]
  public getDevicesByType(
    type: typeof HomeDeviceType.Atw,
  ): HomeDevice<HomeAtwDeviceData>[]
  public getDevicesByType(type: HomeDeviceType): HomeDevice[]
  public getDevicesByType(type: HomeDeviceType): HomeDevice[] {
    return this.getDevices().filter((model) => model.type === type)
  }

  /**
   * Flattens the registry into the picker zone list: name-sorted
   * buildings, each followed by its own name-sorted devices — the
   * grouped shape the consumer's Home picker established. Classic's
   * `getZones` differs by design: it sorts its flat list globally, so
   * children detach from their parents there.
   * @param params - Optional filter.
   * @param params.type - Connection-type discriminator; omitted covers
   * both connection types.
   * @returns The flattened zone nodes.
   */
  public getZones(
    params: { type?: HomeDeviceType | undefined } = {},
  ): HomeFlatZone[] {
    // The membership flags state the building's FULL membership, never
    // the filtered view's: a consumer reads them to scope a building
    // batch write, which always touches every member.
    const allDevices = this.getDevices()
    const ataBuildingIds = new Set(
      allDevices
        .filter((device) => device.isAta())
        .map((device) => device.building.id),
    )
    const atwBuildingIds = new Set(
      allDevices
        .filter((device) => device.isAtw())
        .map((device) => device.building.id),
    )
    return this.getBuildings(params).flatMap(
      ({ devices, id, name }): HomeFlatZone[] => [
        {
          buildingName: name,
          hasAta: ataBuildingIds.has(id),
          hasAtw: atwBuildingIds.has(id),
          id,
          level: 0,
          model: 'homeBuildings',
          name,
        },
        ...devices
          .map((device): HomeDeviceZone => ({
            buildingName: name,
            deviceType: device.isAta() ? 'ata' : 'atw',
            id: device.id,
            level: 1,
            model: 'homeDevices',
            name: device.name,
          }))
          .toSorted((left, right) => left.name.localeCompare(right.name)),
      ],
    )
  }

  /**
   * Upserts the device registry from a flat list of typed device payloads;
   * entries absent from `devices` are pruned.
   * @param devices - Fresh typed device payloads.
   * @param disconnections - Start (UTC) of the streaks an earlier client
   * left open, by unit id, read for a unit that JOINS the registry: one
   * it already holds keeps its own.
   * @returns The connectivity edges this sync crossed, in payload order
   * — a newly upserted wrapper's own included; a steady unit reports
   * nothing.
   */
  public syncDevices(
    devices: TypedHomeDeviceData[],
    disconnections?: ReadonlyMap<string, Temporal.PlainDateTime>,
  ): readonly HomeConnectivityEvent[] {
    const activeIds = new Set<string>()
    const events: HomeConnectivityEvent[] = []
    for (const entry of devices) {
      activeIds.add(entry.device.id)
      const event = this.#upsert(entry, disconnections)
      if (event !== null) {
        events.push(event)
      }
    }
    this.#prune(activeIds)
    return events
  }

  #prune(activeIds: ReadonlySet<string>): void {
    for (const id of this.#devices.keys()) {
      if (!activeIds.has(id)) {
        this.#devices.delete(id)
      }
    }
  }

  #upsert(
    entry: TypedHomeDeviceData,
    disconnections?: ReadonlyMap<string, Temporal.PlainDateTime>,
  ): HomeConnectivityEvent | null {
    const existing = this.#devices.get(entry.device.id)
    if (existing === undefined) {
      const unit = new HomeDevice({
        ...entry,
        disconnectedSince: disconnections?.get(entry.device.id),
      })
      this.#devices.set(entry.device.id, unit)
      return toConnectivityEvent(unit, unit.initialTransition)
    }
    return toConnectivityEvent(
      existing,
      existing.sync(entry.device, entry.isOwner, entry.building),
    )
  }
}
