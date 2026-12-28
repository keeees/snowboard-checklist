import { describe, expect, test } from 'vitest'
import { presetTrips } from '../docs/presets.js'

const EXPECTED_IDS = ['sb-resort', 'sb-powder', 'sb-abroad', 'sb-day', 'sb-indoor']
const AVALANCHE_TRIO = ['雪崩信标', '探杆', '雪铲']

const findTrip = id => presetTrips.find(trip => trip.id === id)
const itemNames = trip => trip.items.map(item => item.name)

describe('presetTrips', () => {
  test('包含五个预设场景且 ID 顺序与结构正确', () => {
    expect(presetTrips.map(trip => trip.id)).toEqual(EXPECTED_IDS)
    for (const trip of presetTrips) {
      expect(trip.kind).toBe('preset')
      expect(trip.preset).toBe(true)
      expect(trip.archived).toBe(false)
      expect(typeof trip.name).toBe('string')
      expect(trip.name.trim().length).toBeGreaterThan(0)
      expect(Array.isArray(trip.items)).toBe(true)
      expect(trip.items.length).toBeGreaterThan(0)
    }
  })

  test('所有装备字段合法且同一行程内 ID 唯一', () => {
    for (const trip of presetTrips) {
      const ids = new Set()
      for (const item of trip.items) {
        expect(typeof item.id).toBe('string')
        expect(item.id.startsWith(`${trip.id}-`)).toBe(true)
        expect(ids.has(item.id)).toBe(false)
        ids.add(item.id)

        expect(typeof item.category).toBe('string')
        expect(item.category.trim().length).toBeGreaterThan(0)
        expect(typeof item.name).toBe('string')
        expect(item.name.trim().length).toBeGreaterThan(0)
        expect(typeof item.essential).toBe('boolean')
        expect(typeof item.rent).toBe('boolean')
        expect(typeof item.note).toBe('string')
        expect(item.checked).toBe(false)
      }
    }
  })

  test('雪崩三件套仅出现在野雪及支持可选野雪的场景中', () => {
    const powder = findTrip('sb-powder')
    expect(powder.backcountry).toBe(true)
    expect(powder.optionalBackcountry).toBe(false)
    expect(powder.safety.trim().length).toBeGreaterThan(0)
    for (const name of AVALANCHE_TRIO) {
      const entry = powder.items.find(item => item.name === name)
      expect(entry).toBeDefined()
      expect(entry.essential).toBe(true)
    }

    for (const id of ['sb-resort', 'sb-abroad']) {
      const trip = findTrip(id)
      expect(trip.backcountry).toBe(false)
      expect(trip.optionalBackcountry).toBe(true)
      for (const name of AVALANCHE_TRIO) {
        expect(itemNames(trip)).toContain(name)
      }
    }

    for (const id of ['sb-day', 'sb-indoor']) {
      const trip = findTrip(id)
      expect(trip.backcountry).toBe(false)
      expect(trip.optionalBackcountry).toBe(false)
      for (const name of AVALANCHE_TRIO) {
        expect(itemNames(trip)).not.toContain(name)
      }
    }
  })

  test('室内练习标出可以现场租借的雪具', () => {
    const rentals = findTrip('sb-indoor').items.filter(item => item.rent)
    expect(rentals.map(item => item.name)).toEqual(expect.arrayContaining(['单板雪板', '单板雪鞋', '单板固定器']))
  })

  test('出国滑雪场景包含关键出入境与保险证件', () => {
    const abroad = findTrip('sb-abroad')
    const names = itemNames(abroad)
    expect(names).toContain('护照与入境材料')
    expect(names).toContain('涵盖滑雪的旅行保险')
    expect(names).toContain('雪具托运预订')
  })

  test('各预设场景之间不共享 items 数组或装备对象引用', () => {
    const itemArrays = new Set(presetTrips.map(trip => trip.items))
    expect(itemArrays.size).toBe(presetTrips.length)

    const allItems = presetTrips.flatMap(trip => trip.items)
    expect(new Set(allItems).size).toBe(allItems.length)
  })
})
