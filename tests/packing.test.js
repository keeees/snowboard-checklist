import { describe, expect, test } from 'vitest'
import { bags, packingStats, suggestedBag } from '../docs/packing.js'
import { presetTrips, skiPresets } from '../docs/presets.js'

describe('suggestedBag', () => {
  test('maps categories and special item names to default bags', () => {
    expect(suggestedBag('单板装备', '单板雪板')).toBe('单板包')
    expect(suggestedBag('行李与证件', '单板包与板刃保护套')).toBe('单板包')
    expect(suggestedBag('雪崩装备', '雪崩信标')).toBe('贴身携带')
    expect(suggestedBag('雪崩装备', '探杆')).toBe('雪场背包')
    expect(suggestedBag('雪场随身', '雪卡 / 雪票')).toBe('随身包')
    expect(suggestedBag('行李与证件', '身份证与住宿预订')).toBe('随身包')
    expect(suggestedBag('行李与证件', '护照与入境材料')).toBe('随身包')
    expect(suggestedBag('行李与证件', '涵盖滑雪的旅行保险')).toBe('随身包')
    expect(suggestedBag('行李与证件', '机票、接驳和住宿凭证')).toBe('随身包')
    expect(suggestedBag('滑雪穿搭', '防水雪服与雪裤')).toBe('行李箱')
    expect(suggestedBag('护具与雪镜', '头盔')).toBe('行李箱')
    expect(suggestedBag('行李与证件', '烘鞋器')).toBe('行李箱')
  })

  test('falls back to 未分包 for legacy or unknown categories', () => {
    expect(suggestedBag('其他装备', '自定义物品')).toBe('未分包')
    expect(suggestedBag('', '未分类物品')).toBe('未分包')
  })

  test('assigns every preset item to a valid bag', () => {
    for (const trip of [...presetTrips, ...skiPresets]) {
      for (const item of trip.items) {
        expect(bags).toContain(item.bag)
        expect(item.bag).toBe(suggestedBag(item.category, item.name))
      }
    }
  })
})

describe('packingStats', () => {
  test('handles empty list', () => {
    expect(packingStats([])).toEqual({
      packed: 0,
      remaining: 0,
      required: 0,
      missing: 0,
      percent: 0
    })
  })

  test('tracks missing essential items and never rounds incomplete progress to 100%', () => {
    const almostDone = Array.from({ length: 1000 }, (_, i) => ({
      checked: i !== 0,
      essential: i === 0
    }))
    expect(packingStats(almostDone)).toEqual({
      packed: 999,
      remaining: 1,
      required: 1,
      missing: 1,
      percent: 99
    })
  })

  test('reports 100% and 0 missing only when all items are packed', () => {
    const items = [
      { checked: true, essential: true },
      { checked: true, essential: false }
    ]
    expect(packingStats(items)).toEqual({
      packed: 2,
      remaining: 0,
      required: 1,
      missing: 0,
      percent: 100
    })
  })
})
