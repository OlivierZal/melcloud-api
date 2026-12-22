export type { AvailabilityAware, FaultAware, Identifiable } from './types.ts'

export { ClassicArea } from './area.ts'
export { ClassicBuilding } from './building.ts'
export {
  type ClassicCommunicationTransition,
  ClassicDevice,
} from './classic-device.ts'
export {
  type ClassicCommunicationEvent,
  ClassicRegistry,
} from './classic-registry.ts'
export {
  type ClassicDeviceAny,
  type ClassicModel,
  isClassicDeviceOfType,
} from './classic-types.ts'
export { ClassicFloor } from './floor.ts'
export { type HomeConnectivityTransition, HomeDevice } from './home-device.ts'
export {
  type HomeBuildingDevices,
  type HomeConnectivityEvent,
  HomeRegistry,
} from './home-registry.ts'
export {
  hasStoppedCommunicating,
  readAnsweredSilence,
  readCommunicationSilence,
  STALE_COMMUNICATION_HOURS,
  STALE_DISCONNECTION_HOURS,
} from './types.ts'
