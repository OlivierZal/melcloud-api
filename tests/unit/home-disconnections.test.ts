import { describe, expect, it } from 'vitest'

import { HomeDeviceType } from '../../src/constants.ts'
import { HomeDevice } from '../../src/entities/home-device.ts'
import {
  formatHomeDisconnections,
  parseHomeDisconnections,
} from '../../src/entities/home-disconnections.ts'
import { Temporal } from '../../src/temporal.ts'
import {
  homeAtwDeviceData,
  homeBuildingRef,
  homeDevice,
} from '../home-fixtures.ts'

const cutOffSince = (id: string, since: string): HomeDevice =>
  new HomeDevice({
    building: homeBuildingRef(),
    device: homeAtwDeviceData({ id, isConnected: false }),
    disconnectedSince: Temporal.PlainDateTime.from(since),
    isOwner: true,
    type: HomeDeviceType.Atw,
  })

describe('stored home disconnections', () => {
  // The registry's order is the listing's, which nothing promises: two
  // units listed the other way round are the same streaks, and a store
  // that writes on a change would be written for none.
  it('reads the same whatever order the units come in, connected ones left out', () => {
    const first = cutOffSince('unit-a', '2026-10-02T10:00:00')
    const second = cutOffSince('unit-b', '2026-10-01T08:30:15.5')
    const connected = homeDevice({ id: 'unit-c' })
    const expected =
      '{"unit-a":"2026-10-02T10:00:00Z","unit-b":"2026-10-01T08:30:15Z"}'

    expect(formatHomeDisconnections([first, connected, second])).toBe(expected)
    expect(formatHomeDisconnections([second, first])).toBe(expected)
  })

  it('writes nothing where every unit is connected', () => {
    expect(formatHomeDisconnections([homeDevice({ id: 'unit-a' })])).toBe('')
    expect(formatHomeDisconnections([])).toBe('')
  })

  it('reads back what it wrote', () => {
    const text = formatHomeDisconnections([
      cutOffSince('unit-a', '2026-10-02T10:00:00'),
    ])

    expect(parseHomeDisconnections(text)).toStrictEqual(
      new Map([['unit-a', Temporal.PlainDateTime.from('2026-10-02T10:00:00')]]),
    )
    expect(parseHomeDisconnections('')).toStrictEqual(new Map())
  })
})
