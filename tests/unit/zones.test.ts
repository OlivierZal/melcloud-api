import { defined, mock } from '@olivierzal/api-core/testing'
import { describe, expect, it } from 'vitest'

import type {
  ClassicAreaZone,
  ClassicBuildingZone,
  ClassicDeviceZone,
  ClassicFloorZone,
  HomeBuildingZone,
  HomeDeviceZone,
} from '../../src/types/index.ts'
import {
  getHomeBuildingId,
  getHomeDeviceId,
  getSubzones,
  getZoneId,
  isHomeBuildingValue,
  isHomeDeviceValue,
  isMergedBuildingValue,
  mergeSameNameBuildings,
  pairSameNameBuildings,
  sortByBuilding,
  tagSameNameBuildings,
  toBuildingKey,
  toMergedItem,
  toMergedValue,
} from '../../src/zones.ts'

const COMBINING_ACUTE_ACCENT = '\u{301}'

const E_WITH_ACUTE = '\u{E9}'

const classicBuilding = (name: string): ClassicBuildingZone =>
  mock<ClassicBuildingZone>({
    areas: [],
    devices: [],
    floors: [],
    model: 'buildings',
    name,
  })

const classicDevice = (id: number, name: string): ClassicDeviceZone =>
  mock<ClassicDeviceZone>({ id, level: 1, model: 'devices', name })

const homeBuilding = (name: string): HomeBuildingZone =>
  mock<HomeBuildingZone>({ buildingName: name, model: 'homeBuildings', name })

const homeDevice = (buildingName: string, name: string): HomeDeviceZone =>
  mock<HomeDeviceZone>({ buildingName, model: 'homeDevices', name })

describe.concurrent('zone list', () => {
  it('flattens every classic subzone collection in order', () => {
    const device = classicDevice(1, 'Unit')
    const area = mock<ClassicAreaZone>({ id: 2 })
    const floor = mock<ClassicFloorZone>({ id: 3 })

    expect(
      getSubzones(
        mock<ClassicBuildingZone>({
          areas: [area],
          devices: [device],
          floors: [floor],
        }),
      ),
    ).toStrictEqual([device, area, floor])
  })

  it('bottoms out on a home zone carrying no subzone key', () => {
    expect(getSubzones(mock<HomeDeviceZone>({ id: 'x' }))).toStrictEqual([])
  })

  it('builds a zone value from model and id', () => {
    expect(getZoneId(11, 'devices')).toBe('devices_11')
    expect(getZoneId('building_1', 'homeBuildings')).toBe(
      'homeBuildings_building_1',
    )
  })

  it('detects home values by fixed-length prefix only', () => {
    expect(isHomeDeviceValue('homeDevices_abc_def')).toBe(true)
    expect(isHomeDeviceValue('devices_11')).toBe(false)
    expect(isHomeBuildingValue('homeBuildings_b_1')).toBe(true)
    expect(isHomeBuildingValue('homeDevices_abc')).toBe(false)
  })

  it('keeps underscores inside a stripped home id', () => {
    expect(getHomeDeviceId('homeDevices_abc_def')).toBe('abc_def')
    expect(getHomeBuildingId('homeBuildings_b_1')).toBe('b_1')
  })

  it('detects a merged value by its prefix', () => {
    expect(isMergedBuildingValue('mergedBuildings_1_b_2')).toBe(true)
    expect(isMergedBuildingValue('buildings_1')).toBe(false)
    expect(isMergedBuildingValue('homeBuildings_mergedBuildings_1')).toBe(false)
  })

  // The devices keep the registry's order, not their own names': the key
  // is the building, so `Salon` stays ahead of `Atelier`.
  it('sorts both accounts by building, a home building leading its devices', () => {
    const maison = classicBuilding('Maison')
    const bureau = classicBuilding('Bureau')
    const chalet = homeBuilding('Chalet')
    const salon = homeDevice('Chalet', 'Salon')
    const atelier = homeDevice('Chalet', 'Atelier')

    expect(
      sortByBuilding([maison, bureau, chalet, salon, atelier]),
    ).toStrictEqual([bureau, chalet, salon, atelier, maison])
  })

  it('keeps the given order between entries of one building name', () => {
    const classicMaison = classicBuilding('Maison')
    const homeMaison = homeBuilding('Maison')
    const salon = homeDevice('Maison', 'Salon')

    expect(sortByBuilding([classicMaison, homeMaison, salon])).toStrictEqual([
      classicMaison,
      homeMaison,
      salon,
    ])
  })

  // The sort keys on the same rule as the pairing, so names differing in
  // spacing alone sort as one.
  it('sorts names differing in spacing alone as one', () => {
    const domicile = classicBuilding(' Domicile')
    const bureau = homeBuilding('Bureau')
    const homeDomicile = homeBuilding('Domicile ')

    expect(sortByBuilding([domicile, bureau, homeDomicile])).toStrictEqual([
      bureau,
      domicile,
      homeDomicile,
    ])
  })

  it('keys a building name trimmed and composed, case kept', () => {
    expect(toBuildingKey('  Domicile\t')).toBe('Domicile')
    // An accent typed as a combining mark keys like its precomposed form.
    expect(toBuildingKey(`Re${COMBINING_ACUTE_ACCENT}sidence`)).toBe(
      `R${E_WITH_ACUTE}sidence`,
    )
    expect(toBuildingKey('domicile')).not.toBe(toBuildingKey('Domicile'))
  })

  // Only the display name moves: the id and model the value is built
  // from, the nested subzones and the Home devices stay as given.
  it('tags the buildings both accounts list under one name, nothing else', () => {
    const living = classicDevice(11, 'Living')
    const classicDomicile = mock<ClassicBuildingZone>({
      devices: [living],
      id: 1,
      model: 'buildings',
      name: 'Domicile',
    })
    const homeDomicile = mock<HomeBuildingZone>({
      buildingName: 'Domicile',
      id: 'b_1',
      model: 'homeBuildings',
      name: 'Domicile',
    })
    const salon = homeDevice('Domicile', 'Salon')
    const bureau = classicBuilding('Bureau')

    expect(
      tagSameNameBuildings([bureau, classicDomicile, homeDomicile, salon]),
    ).toStrictEqual([
      bureau,
      {
        devices: [living],
        id: 1,
        model: 'buildings',
        name: 'Domicile [Classic]',
      },
      {
        buildingName: 'Domicile',
        id: 'b_1',
        model: 'homeBuildings',
        name: 'Domicile [Home]',
      },
      salon,
    ])
    expect(classicDomicile.name).toBe('Domicile')
    expect(homeDomicile.name).toBe('Domicile')
  })

  it('tags building names under the same-house rule', () => {
    const zones = [
      classicBuilding('Atelier '),
      homeBuilding('Atelier'),
      classicBuilding(`Re${COMBINING_ACUTE_ACCENT}sidence`),
      homeBuilding(`R${E_WITH_ACUTE}sidence`),
      classicBuilding('domicile'),
      homeBuilding('Domicile'),
    ]

    expect(tagSameNameBuildings(zones).map(({ name }) => name)).toStrictEqual([
      'Atelier [Classic]',
      'Atelier [Home]',
      `Re${COMBINING_ACUTE_ACCENT}sidence [Classic]`,
      `R${E_WITH_ACUTE}sidence [Home]`,
      'domicile',
      'Domicile',
    ])
  })

  // A name repeated within one account is no cross-account collision,
  // while one both accounts hold tags every building that holds it; a
  // device named after a building keeps its name.
  it('tags a shared name on every building that holds it', () => {
    const zones = [
      classicBuilding('Maison'),
      classicBuilding('Maison'),
      homeBuilding('Maison'),
      classicBuilding('Chalet'),
      classicBuilding('Chalet'),
      homeBuilding('Villa'),
      homeBuilding('Villa'),
      homeDevice('Villa', 'Maison'),
    ]

    expect(tagSameNameBuildings(zones).map(({ name }) => name)).toStrictEqual([
      'Maison [Classic]',
      'Maison [Classic]',
      'Maison [Home]',
      'Chalet',
      'Chalet',
      'Villa',
      'Villa',
      'Maison',
    ])
  })

  // One building per account and name, under the same-house rule: a
  // name either account holds twice, or only one account holds, pairs
  // nothing.
  it('pairs a name held by exactly one building per account', () => {
    const atelier = classicBuilding('Atelier ')
    const homeAtelier = homeBuilding('Atelier')
    const residence = classicBuilding(`Re${COMBINING_ACUTE_ACCENT}sidence`)
    const homeResidence = homeBuilding(`R${E_WITH_ACUTE}sidence`)

    expect(
      pairSameNameBuildings([
        atelier,
        homeAtelier,
        residence,
        homeResidence,
        classicBuilding('domicile'),
        homeBuilding('Domicile'),
        classicBuilding('Maison'),
        classicBuilding('Maison'),
        homeBuilding('Maison'),
        classicBuilding('Chalet'),
        homeBuilding('Villa'),
        homeBuilding('Villa'),
        classicBuilding('Villa'),
        homeDevice('Atelier', 'Atelier'),
      ]),
    ).toStrictEqual([
      { classic: atelier, home: homeAtelier },
      { classic: residence, home: homeResidence },
    ])
  })

  // The value joins both ids whole, a Home id's underscores included,
  // and the house reads and sorts under the Classic building's name.
  it('builds a merged house and its value from its pair', () => {
    const pair = {
      classic: mock<ClassicBuildingZone>({ id: 1, name: 'Domicile' }),
      home: mock<HomeBuildingZone>({ id: 'b_2', name: 'Domicile ' }),
    }

    expect(toMergedItem(pair)).toStrictEqual({
      buildingName: 'Domicile',
      id: '1_b_2',
      level: 0,
      model: 'mergedBuildings',
      name: 'Domicile',
    })
    expect(toMergedValue(pair)).toBe('mergedBuildings_1_b_2')
  })

  // ONE entry for the house, no account named: the units of both
  // accounts in name order, then the Classic areas and floors, each
  // still addressable on its own.
  it('lists a house both accounts share as one entry over all it holds', () => {
    const area = mock<ClassicAreaZone>({
      devices: [],
      id: 31,
      level: 1,
      model: 'areas',
      name: 'Aile',
    })
    const floor = mock<ClassicFloorZone>({
      areas: [],
      devices: [],
      id: 21,
      level: 1,
      model: 'floors',
      name: 'Étage',
    })
    const salon = classicDevice(11, 'Salon')
    const domicile = mock<ClassicBuildingZone>({
      areas: [area],
      devices: [salon],
      floors: [floor],
      id: 1,
      model: 'buildings',
      name: 'Domicile',
    })
    const bureau = homeDevice('Domicile', 'Bureau')
    const villa = homeBuilding('Villa')
    const terrasse = homeDevice('Villa', 'Terrasse')
    const [first, ...rest] = sortByBuilding(
      mergeSameNameBuildings([
        domicile,
        homeBuilding('Domicile'),
        bureau,
        villa,
        terrasse,
      ]),
    )
    const house = defined(first)

    expect(house).toMatchObject({
      buildingName: 'Domicile',
      model: 'mergedBuildings',
      name: 'Domicile',
    })
    expect(getSubzones(house)).toStrictEqual([bureau, salon, area, floor])
    expect(rest).toStrictEqual([villa, terrasse])
    expect(tagSameNameBuildings([house]).map(({ name }) => name)).toStrictEqual(
      ['Domicile'],
    )
  })

  // The pairing rule decides what merges: names differing in spacing make
  // one house, read under the trimmed name, and each house keeps its own
  // Home units.
  it('merges each house under the pairing rule, with its own Home units', () => {
    const bureau = homeDevice('Domicile', 'Bureau')
    const terrasse = homeDevice('Villa', 'Terrasse')
    const houses = mergeSameNameBuildings([
      classicBuilding('Domicile '),
      homeBuilding('Domicile'),
      bureau,
      classicBuilding('Villa'),
      homeBuilding('Villa'),
      terrasse,
    ])

    expect(
      houses.map((house) => [house.model, house.name, getSubzones(house)]),
    ).toStrictEqual([
      ['mergedBuildings', 'Domicile', [bureau]],
      ['mergedBuildings', 'Villa', [terrasse]],
    ])
  })

  // A name either account holds twice is no single house: its buildings
  // stay, each tagged with its account.
  it('leaves a name held twice by one account as tagged buildings', () => {
    const zones = [
      classicBuilding('Maison'),
      classicBuilding('Maison'),
      homeBuilding('Maison'),
    ]

    expect(mergeSameNameBuildings(zones)).toStrictEqual(zones)
    expect(tagSameNameBuildings(zones).map(({ name }) => name)).toStrictEqual([
      'Maison [Classic]',
      'Maison [Classic]',
      'Maison [Home]',
    ])
  })
})
