import { describe, expect, it } from 'vitest'

import { HomeDeviceType } from '../../src/constants.ts'
import { HomeDevice } from '../../src/entities/home-device.ts'
import { STALE_DISCONNECTION_HOURS } from '../../src/entities/types.ts'
import { Temporal } from '../../src/temporal.ts'
import {
  homeAtwDevice,
  homeAtwDeviceData,
  homeBuildingRef,
  homeDevice,
} from '../home-fixtures.ts'

const MINUTES_PER_HOUR = 60
const HALF_THE_WAIT = (STALE_DISCONNECTION_HOURS * MINUTES_PER_HOUR) / 2
const PAST_THE_WAIT = STALE_DISCONNECTION_HOURS * MINUTES_PER_HOUR + 1

// A unit that joins over a streak an earlier client left open.
const joinSince = (
  minutesAgo: number,
  isConnected: boolean,
): { device: HomeDevice; since: Temporal.PlainDateTime } => {
  const since = Temporal.Now.plainDateTimeISO('UTC').subtract({
    minutes: minutesAgo,
  })
  const device = new HomeDevice({
    building: homeBuildingRef(),
    device: homeAtwDeviceData({ id: 'atw-1', isConnected }),
    disconnectedSince: since,
    isOwner: true,
    type: HomeDeviceType.Atw,
  })
  return { device, since }
}

describe('home device entity', () => {
  it('discriminates ATA via isAta()/isAtw()', () => {
    const ata = homeDevice({ id: 'ata-1' })

    expect(ata.isAta()).toBe(true)
    expect(ata.isAtw()).toBe(false)
  })

  it('discriminates ATW via isAta()/isAtw()', () => {
    const atw = homeAtwDevice({ id: 'atw-1' })

    expect(atw.isAta()).toBe(false)
    expect(atw.isAtw()).toBe(true)
  })

  it('restates isOwner on every sync', () => {
    const owned = homeAtwDevice({ id: 'atw-1' }, true)

    expect(owned.isOwner).toBe(true)

    owned.sync(homeAtwDeviceData({ id: 'atw-1' }), true, homeBuildingRef())

    expect(owned.isOwner).toBe(true)

    owned.sync(homeAtwDeviceData({ id: 'atw-1' }), false, homeBuildingRef())

    expect(owned.isOwner).toBe(false)
  })

  it('tracks the start of a disconnection streak across syncs', () => {
    const device = homeDevice({ id: 'ata-1', isConnected: false })
    const start = device.disconnectedSince

    expect(start).not.toBeNull()

    device.sync({ ...device.data, isConnected: false }, true, homeBuildingRef())

    expect(device.disconnectedSince).toBe(start)

    device.sync({ ...device.data, isConnected: true }, true, homeBuildingRef())

    expect(device.disconnectedSince).toBeNull()
  })

  it('starts with no disconnection streak while connected', () => {
    const device = homeDevice({ id: 'ata-2' })

    expect(device.disconnectedSince).toBeNull()
    expect(device.initialTransition).toBeNull()
  })

  it('answers the edge each payload crosses, the constructing one included', () => {
    const device = homeDevice({ id: 'ata-1', isConnected: false })
    const since = device.disconnectedSince

    expect(device.initialTransition).toStrictEqual({
      kind: 'disconnected',
      since,
    })
    expect(
      device.sync(
        { ...device.data, isConnected: false },
        true,
        homeBuildingRef(),
      ),
    ).toBeNull()
    expect(
      device.sync(
        { ...device.data, isConnected: true },
        true,
        homeBuildingRef(),
      ),
    ).toStrictEqual({ kind: 'reconnected', since, syncs: 2 })
  })

  // A streak an earlier client left open goes on from its own start, and
  // the wrapper says at once where it stands.
  describe('over a streak an earlier client left open', () => {
    it('goes on from its start inside the stale window', () => {
      const { device, since } = joinSince(HALF_THE_WAIT, false)

      expect(device.disconnectedSince).toBe(since)
      expect(device.initialTransition).toStrictEqual({
        kind: 'disconnected',
        since,
      })
    })

    it('reads `stale` at once past the window, and once', () => {
      const { device, since } = joinSince(PAST_THE_WAIT, false)

      expect(device.initialTransition).toStrictEqual({ kind: 'stale', since })
      expect(device.sync(device.data, true, homeBuildingRef())).toBeNull()
    })

    it('closes it, no sync counted, for a unit that came back in between', () => {
      const { device, since } = joinSince(HALF_THE_WAIT, true)

      expect(device.disconnectedSince).toBeNull()
      expect(device.initialTransition).toStrictEqual({
        kind: 'reconnected',
        since,
        syncs: 0,
      })
    })
  })
})
