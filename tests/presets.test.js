import { describe, expect, test } from 'vitest'
import { presetTrips, skiPresets } from '../docs/presets.js'

const EXPECTED_IDS = ['sb-resort', 'sb-powder', 'sb-abroad', 'sb-day', 'sb-indoor']
const AVALANCHE_TRIO = ['雪崩信标', '探杆', '雪铲']

const findTrip = id => presetTrips.find(trip => trip.id === id)
const itemNames = trip => trip.items.map(item => item.name)

test.each([
  ['ski-powder', '道外深粉野雪', 24, 23, 0, 4, '雪板 / 固定器', '保温水'],
  ['ski-resort', '道内雪场一日滑行', 16, 10, 0, 1, '雪板 / 固定器', '水与能量棒'],
  ['ski-multi', '远途多日滑雪', 23, 20, 0, 2, '身份证 / 护照', '备用保暖层'],
  ['ski-indoor', '室内雪场 / 轻装练习', 9, 3, 3, 3, '防水外套与雪裤', '润唇膏']
])('原版双板 %s 保留装备顺序、必带、租赁和备注', (id, name, count, required, rentals, notes, first, last) => {
  const trip = skiPresets.find(entry => entry.id === id)
  expect(trip).toMatchObject({ name, sport: 'ski' })
  expect(trip.items).toHaveLength(count)
  expect(trip.items.filter(item => item.essential)).toHaveLength(required)
  expect(trip.items.filter(item => item.rent)).toHaveLength(rentals)
  expect(trip.items.filter(item => item.note)).toHaveLength(notes)
  expect(trip.items[0].name).toBe(first)
  expect(trip.items.at(-1).name).toBe(last)
  expect(itemNames(trip)).toContain(id === 'ski-multi' ? '雪鞋与雪仗' : '雪仗')
  expect(trip.safety.length).toBeGreaterThan(0)
})

describe('presetTrips', () => {
  test('五个单板和五个双板场景的 ID 顺序与结构正确', () => {
    expect(presetTrips.map(trip => trip.id)).toEqual(EXPECTED_IDS)
    expect(skiPresets.map(trip => trip.id)).toEqual(['ski-powder', 'ski-resort', 'ski-multi', 'ski-indoor', 'ski-xinjiang'])
    for (const trip of [...presetTrips, ...skiPresets]) {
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
    for (const trip of [...presetTrips, ...skiPresets]) {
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

test('新疆滑雪保留七组装备和必带标记，默认不带个人进度', () => {
  const { items } = skiPresets.find(trip => trip.id === 'ski-xinjiang')
  const groups = [...new Set(items.map(item => item.category))]
  expect(groups).toEqual(['雪崩安全', '滑雪装备', '服装', '安全与应急', '补给', '安全与通信', '个人用品'])
  expect(groups.map(group => items.filter(item => item.category === group).length)).toEqual([4, 13, 15, 5, 2, 2, 6])
  expect(items.filter(item => item.essential)).toHaveLength(18)
  expect(items.every(item => !item.checked && item.bag !== '未分包')).toBe(true)
  expect(items.map(item => item.note).join(' ')).not.toMatch(/寄出|寄走|快递|之前放在|已带/)
})
