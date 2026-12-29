import { describe, expect, test } from 'vitest'
import { parseLocal, resolvePhrase, validateAgentResult, validateVisionResult, missingItems, normalizeName } from '../docs/assistant-core.js'
import { skiPresets, presetTrips } from '../docs/presets.js'

const xinjiang = skiPresets.find(trip => trip.id === 'ski-xinjiang').items
const board = presetTrips[0].items
const names = (result) => result.operations.map(op => op.name)

describe('本地语音指令解析', () => {
  test('否定装好与同句不同操作不会被误勾选', () => {
    expect(parseLocal('头盔还没装好', xinjiang).operations).toMatchObject([{ name: '头盔', op: 'uncheck' }])
    expect(parseLocal('头盔装好了，雪镜不用带', xinjiang).operations).toMatchObject([{ name: '头盔', op: 'check' }, { name: '雪镜', op: 'uncheck' }])
  })
  test('一句话勾选多件装备', () => {
    const r = parseLocal('头盔装好了，雪镜也放进去了', xinjiang)
    expect(r.intent).toBe('check')
    expect(names(r)).toEqual(['头盔', '雪镜'])
  })
  test('识别旧写法“雪仗”', () => {
    expect(normalizeName('雪仗')).toBe('雪杖')
    expect(names(parseLocal('雪仗带了', xinjiang))).toEqual(['雪杖（双板适用）'])
  })
  test('简称匹配到完整名称', () => {
    expect(names(parseLocal('固定器放进去了', board))).toEqual(['单板固定器'])
    expect(names(parseLocal('袜子装好了', xinjiang))).toEqual(['滑雪袜'])
  })
  test('多义时返回候选而不是直接勾选', () => {
    const r = parseLocal('手套装好了', xinjiang)
    expect(r.operations).toEqual([])
    expect(r.ambiguous[0].candidates.length).toBeGreaterThan(1)
  })
  test('精确名称优先于包含它的更长名称', () => {
    const r = resolvePhrase('雪镜', xinjiang)
    expect(r.status).toBe('match')
    expect(r.item.name).toBe('雪镜')
  })
  test('查询缺项', () => {
    expect(parseLocal('还差哪些必带的？', xinjiang)).toMatchObject({ intent: 'missing', essentialOnly: true })
    expect(parseLocal('还有什么没装', xinjiang)).toMatchObject({ intent: 'missing', essentialOnly: false })
  })
  test('取消勾选与撤销', () => {
    const r = parseLocal('取消勾选头盔', xinjiang)
    expect(r.intent).toBe('uncheck')
    expect(r.operations[0]).toMatchObject({ name: '头盔', op: 'uncheck' })
    expect(parseLocal('撤销', xinjiang).intent).toBe('undo')
  })
  test('添加装备', () => {
    expect(parseLocal('添加暖宝宝', board)).toMatchObject({ intent: 'add', name: '暖宝宝' })
  })
  test('找不到的装备进入 unmatched', () => {
    expect(parseLocal('钢琴装好了', xinjiang).unmatched).toEqual(['钢琴'])
  })
  test('缺项列表', () => {
    const items = [{ id: '1', name: 'a', checked: true, essential: true }, { id: '2', name: 'b', checked: false, essential: true }, { id: '3', name: 'c', checked: false, essential: false }]
    expect(missingItems(items, true).map(i => i.id)).toEqual(['2'])
    expect(missingItems(items, false).map(i => i.id)).toEqual(['2', '3'])
  })
})

describe('代理结果校验', () => {
  test('丢弃不属于当前清单的 id 和非法操作', () => {
    const r = validateAgentResult({ intent: 'check', operations: [{ id: xinjiang[0].id, op: 'check' }, { id: 'not-here', op: 'check' }, { id: xinjiang[1].id, op: 'delete' }] }, xinjiang)
    expect(r.operations.map(op => op.id)).toEqual([xinjiang[0].id])
    expect(r.rejected).toEqual(['not-here', xinjiang[1].id])
  })
  test('未知意图归一为 unknown，候选只保留有效 id', () => {
    const r = validateAgentResult({ intent: 'explode', ambiguous: [{ phrase: '手套', candidates: [xinjiang[0].id, 'x'] }] }, xinjiang)
    expect(r.intent).toBe('unknown')
    expect(r.ambiguous[0].candidates).toHaveLength(1)
  })
  test('视觉结果过滤无效 id 并限制置信度', () => {
    const r = validateVisionResult({ detections: [{ id: xinjiang[0].id, confidence: 7 }, { id: 'nope', confidence: 1 }, { id: xinjiang[0].id }] }, xinjiang)
    expect(r.detections).toHaveLength(1)
    expect(r.detections[0].confidence).toBe(1)
  })
})
