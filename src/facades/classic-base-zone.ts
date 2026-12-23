import type {
  ClassicArea,
  ClassicBuilding,
  ClassicFloor,
} from '../entities/index.ts'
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
import { toAtaSetpoint } from './ata-setpoint.ts'
import { ClassicBaseFacade } from './classic-base.ts'
import {
  aggregateClassicAtaGroupStates,
  classicGroupMemberModes,
  classicGroupMemberStates,
} from './home-ata-group.ts'

// The group endpoint hands ONE state to every unit of the zone, and a
// unit drops a setpoint off the half degree: the state goes out on the
// grid a device write uses. No bounds are applied: units of several
// ranges and modes are MELCloud's to hold, each to its own. A `null`
// setpoint is the group's "leave as it is" and stays one.
const toWireGroupState = (state: ClassicGroupState): ClassicGroupState =>
  typeof state.SetTemperature === 'number'
    ? { ...state, SetTemperature: toAtaSetpoint(state.SetTemperature, null) }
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
   * Applies a state to the zone's ATA devices in one group write; a
   * `null` or absent field leaves that setting as it is. Once MELCloud
   * has accepted the write, the zone's ATA models take the fields
   * that carry a value, and the sync notification fires for the ATA
   * type.
   * @param state - Group state to apply.
   * @throws A {@link NoChangesError} when `state` is an empty object:
   * nothing is sent.
   * @throws An {@link UpdateRejectedError} when MELCloud refuses the
   * state.
   */
  public async updateGroupState(state: ClassicGroupState): Promise<void> {
    await this.#writeGroupState(toWireGroupState(state))
  }

  // The write itself. The decorators read the state it is GIVEN (the
  // models take the fields that carry a value), which is why the
  // setpoint is put on its grid by the caller above, not in here.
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
