import type {
  ClassicArea,
  ClassicBuilding,
  ClassicFloor,
} from '../entities/index.ts'
import type { HomeOperationMode } from '../enum-mappings.ts'
import type { TemperatureRange } from '../temperature-range.ts'
import { type ClassicOperationMode, ClassicDeviceType } from '../constants.ts'
import { classicUpdateDevices, syncDevices } from '../decorators/index.ts'
import { assertUpdateAccepted } from '../errors/index.ts'
import {
  type ClassicGroupState,
  type ClassicSetGroupPostData,
  type Result,
  ok,
} from '../types/index.ts'
import { resolved } from '../utils.ts'
import type { ClassicZoneFacade } from './classic-types.ts'
import { sharedRange, toAtaSetpoint } from './ata-setpoint.ts'
import { ClassicBaseFacade } from './classic-base.ts'
import {
  aggregateClassicAtaGroupStates,
  classicGroupMemberModes,
  classicGroupMemberRanges,
  classicGroupMemberStates,
} from './home-ata-group.ts'

// The group endpoint hands ONE state to every unit of the zone, and a
// unit keeps the setpoint it held over one off the half degree or
// outside its bounds: the state goes out on the grid a device write
// uses, then within the range the units share. Where they share none
// (`null`) it goes out as asked, on its grid: no one value is every
// unit's nearest. A `null` setpoint is the group's "leave as it is"
// and stays one.
const toWireGroupState = (
  state: ClassicGroupState,
  range: TemperatureRange | null,
): ClassicGroupState =>
  typeof state.SetTemperature === 'number'
    ? { ...state, SetTemperature: toAtaSetpoint(state.SetTemperature, range) }
    : state

/**
 * Abstract base for zone facades (building, floor, area) that support ATA group
 * operations.
 * @template T - Zone model class (area, building, or floor) backing this
 * facade in the registry.
 */
export abstract class BaseZoneFacade<
  T extends ClassicArea | ClassicBuilding | ClassicFloor,
>
  extends ClassicBaseFacade<T>
  implements ClassicZoneFacade
{
  protected abstract readonly groupSpecificationKey: keyof ClassicSetGroupPostData['Specification']

  // MELCloud has a read of its own for a group (`/Group/Get`), and this is
  // not it: it fails for some buildings whose units the listing gives
  // well, answered nothing for a group of mixed setpoints, and cost a
  // request at every read. A read hands out a new state and leaves the
  // members alone: a member's snapshot is the body of its next write.
  /**
   * Reads the zone's ATA group off its units, as last synced: a field
   * where every unit agrees carries the shared value, a diverging one
   * reads `null`. No wire call.
   * @returns A success result wrapping the group state.
   */
  public async getGroup(): Promise<Result<ClassicGroupState>> {
    const devices = await resolved(this.devices)
    return ok(aggregateClassicAtaGroupStates(classicGroupMemberStates(devices)))
  }

  /**
   * Member operation modes in the one group vocabulary
   * (Classic-numbered), projected from the members' synced list data —
   * no wire call. Non-ATA members are dropped, like on every other read
   * of the ATA group contract.
   * @param options - Member filter.
   * @param options.poweredOnly - `true` keeps only powered-on members.
   * @returns One mode per kept ATA member, in member order.
   */
  public getMemberOperationModes({
    poweredOnly: isPoweredOnly,
  }: {
    poweredOnly: boolean
  }): ClassicOperationMode[] {
    return classicGroupMemberModes(this.devices, isPoweredOnly)
  }

  /**
   * The setpoint range the zone's ATA units share for an operation
   * mode, off their synced list data: no request is sent. The zone is
   * sent ONE setpoint, so it answers a range only where it is every
   * unit's.
   * @param mode - Operation mode to resolve, in either vocabulary; left
   * out or `null`, each unit is read in the mode it holds (the last
   * sync, or the last write).
   * @returns The interval every ATA unit of the zone resolves, or `null`
   * when they resolve different ones, when one resolves none, or when
   * the zone holds no ATA unit.
   */
  public getTemperatureRange(
    mode?: ClassicOperationMode | HomeOperationMode | null,
  ): TemperatureRange | null {
    return sharedRange(classicGroupMemberRanges(this.devices, mode))
  }

  /**
   * Applies a state to the zone's ATA devices in one group write; a
   * `null` or absent field leaves that setting as it is. A setpoint
   * goes out on the half degree, then within the range the units share
   * ({@link getTemperatureRange}, for the mode the state names, or with
   * none named for the mode each unit holds, by the last sync or the
   * last write); where they share none it goes out as asked, on its
   * half degree. Once MELCloud has accepted the write, the zone's ATA
   * models take the fields that carry a value, as they were sent, and
   * the sync notification fires for the ATA type.
   * @param state - Group state to apply.
   * @throws A {@link NoChangesError} when `state` is an empty object:
   * nothing is sent.
   * @throws An {@link UpdateRejectedError} when MELCloud refuses the
   * state.
   */
  public async updateGroupState(state: ClassicGroupState): Promise<void> {
    await this.#writeGroupState(
      toWireGroupState(state, this.getTemperatureRange(state.OperationMode)),
    )
  }

  // The write itself. The decorators read the state it is GIVEN (the
  // models take the fields that carry a value), which is why the
  // setpoint is put on its grid and within its range by the caller
  // above, not in here.
  @syncDevices({ type: ClassicDeviceType.Ata })
  @classicUpdateDevices({ type: ClassicDeviceType.Ata })
  async #writeGroupState(state: ClassicGroupState): Promise<void> {
    assertUpdateAccepted(
      await this.api.updateGroupState({
        postData: {
          Specification: { [this.groupSpecificationKey]: this.id },
          State: state,
        },
      }),
    )
  }
}
