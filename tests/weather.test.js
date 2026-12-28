import { afterEach, describe, expect, test, vi } from 'vitest'
import { findPlaces, forecast, normalizePlan, suggestGear, tripDays } from '../docs/weather.js'

afterEach(() => vi.unstubAllGlobals())

describe('tripDays', () => {
  test('counts inclusive days for valid YYYY-MM-DD range', () => {
    expect(tripDays('2026-01-10', '2026-01-10')).toBe(1)
    expect(tripDays('2026-01-10', '2026-01-12')).toBe(3)
    expect(tripDays('2026-01-30', '2026-02-02')).toBe(4)
    expect(tripDays('2026-12-31', '2027-01-01')).toBe(2)
    expect(tripDays('2028-02-28', '2028-03-01')).toBe(3)
  })

  test('throws on missing, invalid, or reversed dates', () => {
    expect(() => tripDays('', '2026-01-10')).toThrow()
    expect(() => tripDays('2026-01-10', undefined)).toThrow()
    expect(() => tripDays(null, '2026-01-10')).toThrow()
    expect(() => tripDays('2026/01/10', '2026-01-12')).toThrow()
    expect(() => tripDays('2026-02-30', '2026-03-01')).toThrow()
    expect(() => tripDays('2026-01-12', '2026-01-10')).toThrow()
    expect(() => normalizePlan({ destination: '  ', start: '2027-01-01', end: '2027-01-01' })).toThrow()
  })
})

test('only the complete local date range contributes to daily extremes', async () => {
  const daily = {
    time: ['2027-01-01', '2027-01-02', '2027-01-03'], temperature_2m_min: [-38, -8, -12],
    snowfall_sum: [90, 5, 6], wind_speed_10m_max: [80, 36, 22]
  }
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ daily })))
  const get = (end = '2027-01-03') => forecast({ latitude: 41, longitude: 115 }, '2027-01-02', end, new AbortController().signal)
  await expect(get()).resolves.toEqual({ minTemp: -12, snowfall: 6, wind: 36 })
  await expect(get('2027-01-04')).resolves.toBeNull()
  daily.snowfall_sum[1] = null
  await expect(get()).rejects.toThrow('不完整')
  daily.snowfall_sum[1] = 1
  daily.time[2] = '2027-01-04'
  await expect(get()).rejects.toThrow('不完整')
})

test('rejects coordinates outside the API contract', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ results: [{ name: '测试', latitude: -95, longitude: 49 }] })))
  await expect(findPlaces('测试', new AbortController().signal)).rejects.toThrow('坐标')
})

describe('suggestGear', () => {
  test('uses ski categories and recognizes the original name for hand warmers', () => {
    const items = suggestGear(4, { minTemp: -20, snowfall: 6, wind: 12 }, [{ name: '暖宝宝' }], 'ski')
    expect(items.map(item => item.category)).toEqual(['保暖分层', '护具防护'])
  })

  test('recommends gear at exact thresholds and skips below thresholds', () => {
    expect(suggestGear(2, { minTemp: -9, snowfall: 4.9, wind: 34 }, [])).toEqual([])

    const res = suggestGear(3, { minTemp: -10, snowfall: 5, wind: 35 }, [])
    expect(res.map(item => item.name)).toEqual([
      '备用排汗内层',
      '暖贴',
      '低光雪镜片',
      '防风面罩'
    ])
    for (const item of res) {
      expect(typeof item.category).toBe('string')
      expect(item.category.length).toBeGreaterThan(0)
      expect(typeof item.note).toBe('string')
      expect(item.note.length).toBeGreaterThan(0)
    }
  })

  test('handles null weather and deduplicates by trimmed existing item name', () => {
    const existing = [{ name: '  备用排汗内层 ' }, { name: '暖贴\t' }]
    const snapshot = structuredClone(existing)

    expect(suggestGear(3, null, []).map(item => item.name)).toEqual(['备用排汗内层'])
    expect(
      suggestGear(4, { minTemp: -15, snowfall: 10, wind: 40 }, existing).map(item => item.name)
    ).toEqual(['低光雪镜片', '防风面罩'])
    expect(existing).toEqual(snapshot)
  })
})
