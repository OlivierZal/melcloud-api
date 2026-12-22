import { defined } from '@olivierzal/api-core/testing'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClassicRegistry } from '../../src/entities/index.ts'
import { ClassicDeviceType } from '../../src/constants.ts'
import { EntityNotFoundError } from '../../src/errors/index.ts'
import { ClassicDeviceAtaFacade } from '../../src/facades/classic-device-ata.ts'
import { HomeDeviceAtaFacade } from '../../src/facades/home-device-ata.ts'
import { Temporal } from '../../src/temporal.ts'
import {
  assertClassicDeviceType,
  classicAreaData,
  classicAtaDevice,
  classicAtaDeviceData,
  classicBuildingData,
  classicFloorData,
  createMockClassicApi,
  populatedClassicRegistry,
} from '../classic-fixtures.ts'
import {
  createMockHomeApi,
  homeDevice,
  pruneHomeDevice,
  resetHomeDevices,
} from '../home-fixtures.ts'

// `isAvailable` answers one question on both dialects — has this unit
// gone quiet for longer than its dialect waits? — from two different
// sources: Classic reads a last-communication timestamp, Home a
// disconnection streak. That difference is real and is not the contract;
// what follows is. So is the wait, stated per leg: a day for a stamp on
// the building's own clock, an hour for a verdict MELCloud gives itself.
//
// The clauses live here once because the dialects diverging on one of
// them is not hypothetical: 45.0.1 fixed Classic reading a pruned id as
// reachable where Home already threw, with both at 100% coverage and
// nothing asking them the same question.
const MINUTES_PER_HOUR = 60

/**
 * Runs the `isAvailable` contract against one dialect.
 * @param name - Implementation label used in the test titles.
 * @param leg - What the dialect brings.
 * @param leg.hours - How long the dialect waits before it gives up.
 * @param leg.read - Reads availability for a unit quiet that many minutes.
 * @param leg.readPruned - Reads availability once the registry has dropped
 * the id, which must throw rather than answer.
 */
const describeIsAvailableContract = (
  name: string,
  {
    hours,
    read,
    readPruned,
  }: {
    hours: number
    read: (silentMinutes: number) => boolean
    readPruned: () => boolean
  },
): void => {
  describe(`isAvailable — ${name}`, () => {
    beforeEach(resetHomeDevices)

    it.each([
      { isAvailable: true, label: 'heard from just now', silentMinutes: 0 },
      {
        isAvailable: true,
        label: `quiet for just under ${String(hours)} h`,
        silentMinutes: hours * MINUTES_PER_HOUR - 1,
      },
      {
        isAvailable: false,
        label: `quiet for just over ${String(hours)} h`,
        silentMinutes: hours * MINUTES_PER_HOUR + 1,
      },
    ])(
      'reads a unit $label as isAvailable=$isAvailable',
      ({ isAvailable, silentMinutes }) => {
        expect(read(silentMinutes)).toBe(isAvailable)
      },
    )

    it('propagates a pruned id instead of reading available', () => {
      expect(readPruned).toThrow(EntityNotFoundError)
    })
  })
}

const now = (): Temporal.PlainDateTime => Temporal.Now.plainDateTimeISO('UTC')

const classicRegistry = (): ClassicRegistry => {
  const registry = populatedClassicRegistry({
    areas: [classicAreaData()],
    buildings: [classicBuildingData()],
    floors: [classicFloorData()],
  })
  return registry
}

const classicFacade = (
  registry: ClassicRegistry,
  device = classicAtaDevice(),
): ClassicDeviceAtaFacade => {
  registry.syncDevices([device])
  const instance = defined(registry.devices.getById(device.DeviceID))
  assertClassicDeviceType(instance, ClassicDeviceType.Ata)
  return new ClassicDeviceAtaFacade(
    createMockClassicApi({ registry }),
    instance,
  )
}

describeIsAvailableContract('Classic device', {
  hours: 24,
  read: (silentMinutes) =>
    classicFacade(
      classicRegistry(),
      classicAtaDevice({
        Device: classicAtaDeviceData({
          LastTimeStamp: now().subtract({ minutes: silentMinutes }).toString(),
        }),
      }),
    ).isAvailable,
  readPruned: () => {
    const registry = classicRegistry()
    const facade = classicFacade(registry)
    registry.syncDevices([])
    return facade.isAvailable
  },
})

// Home expresses silence as a disconnection streak, so the clock is
// moved rather than the payload; `isConnected` stays true for a unit
// heard from just now.
describeIsAvailableContract('Home device', {
  hours: 1,
  read: (silentMinutes) => {
    const facade = new HomeDeviceAtaFacade(
      createMockHomeApi(),
      homeDevice({
        id: `contract-available-${String(silentMinutes)}`,
        isConnected: silentMinutes === 0,
      }),
    )
    if (silentMinutes === 0) {
      return facade.isAvailable
    }
    const later = now().add({ minutes: silentMinutes })
    const spy = vi
      .spyOn(Temporal.Now, 'plainDateTimeISO')
      .mockReturnValue(later)
    try {
      return facade.isAvailable
    } finally {
      spy.mockRestore()
    }
  },
  readPruned: () => {
    const facade = new HomeDeviceAtaFacade(
      createMockHomeApi(),
      homeDevice({ id: 'contract-available-pruned' }),
    )
    pruneHomeDevice('contract-available-pruned')
    return facade.isAvailable
  },
})
