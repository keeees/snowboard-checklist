import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createProxy, createMockProvider, createOpenAIProvider, resolveProvider } from '../apps/proxy/server.mjs'

const items = [{ id: 'a', name: '头盔', checked: false, essential: true }, { id: 'b', name: '雪镜', checked: false, essential: true }]

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return 'http://127.0.0.1:' + server.address().port
}
const post = (base, path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('本地代理', () => {
  const mock = createProxy({ provider: createMockProvider() })
  const openaiNoKey = createProxy({ provider: createOpenAIProvider({}), env: {} })
  let mockUrl, openaiUrl
  beforeAll(async () => { mockUrl = await listen(mock); openaiUrl = await listen(openaiNoKey) })
  afterAll(() => { mock.close(); openaiNoKey.close() })

  test('默认 provider 是 openai', () => {
    expect(resolveProvider({}).name).toBe('openai')
    expect(resolveProvider({ AI_PROVIDER: 'mock' }).name).toBe('mock')
    expect(() => resolveProvider({ AI_PROVIDER: 'other' })).toThrow()
  })
  test('健康检查不泄露 Key', async () => {
    const body = await (await fetch(openaiUrl + '/health')).json()
    expect(body).toEqual({ ok: true, provider: 'openai', configured: false })
  })
  test('mock 解析语音指令', async () => {
    const body = await (await post(mockUrl, '/v1/interpret', { text: '头盔装好了，雪镜也放进去了', items })).json()
    expect(body.provider).toBe('mock')
    expect(body.operations.map(op => op.id)).toEqual(['a', 'b'])
  })
  test('mock 图片识别按文件名返回清单内装备', async () => {
    const body = await (await post(mockUrl, '/v1/vision', { filename: '头盔_雪镜.jpg', items })).json()
    expect(body.detections.map(d => d.id)).toEqual(['a', 'b'])
  })
  test('没有 OPENAI_API_KEY 时返回 503 并提示本机兜底', async () => {
    const response = await post(openaiUrl, '/v1/interpret', { text: '头盔装好了', items })
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ fallback: 'local' })
  })
  test('参数校验', async () => {
    expect((await post(mockUrl, '/v1/interpret', { text: '', items })).status).toBe(400)
    expect((await fetch(mockUrl + '/v1/other', { method: 'POST' })).status).toBe(404)
  })
  test('非法 JSON 对象、装备与图片格式返回 400', async () => {
    expect((await post(mockUrl, '/v1/interpret', null)).status).toBe(400)
    expect((await post(mockUrl, '/v1/interpret', { text: '头盔', items: [null] })).status).toBe(400)
    expect((await post(mockUrl, '/v1/vision', { image: 'not base64', items })).status).toBe(400)
    expect((await post(mockUrl, '/v1/vision', { image: 'YWJj', mime: 'text/html', items })).status).toBe(400)
    const response = await fetch(mockUrl + '/v1/interpret', { method: 'POST', body: '{' })
    expect(response.status).toBe(400)
  })
  test('本机和原生 Origin 可访问，任意外站被拒绝', async () => {
    for (const origin of ['http://127.0.0.1:4178', 'capacitor://localhost', 'https://localhost', 'https://keeees.github.io']) {
      const response = await fetch(mockUrl + '/health', { headers: { origin } })
      expect(response.status).toBe(200)
      expect(response.headers.get('access-control-allow-origin')).toBe(origin)
    }
    expect((await fetch(mockUrl + '/health', { headers: { origin: 'https://external.invalid' } })).status).toBe(403)
  })
  test('没有 Key 的图片识别也返回明确错误', async () => {
    const response = await post(openaiUrl, '/v1/vision', { image: 'YWJj', mime: 'image/jpeg', items })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'OPENAI_API_KEY 未配置', fallback: 'local' })
  })
  test('超过 8 MiB 的请求明确返回 413', async () => {
    const response = await post(mockUrl, '/v1/interpret', { text: 'x'.repeat(8 * 1024 * 1024), items })
    expect(response.status).toBe(413)
  })
})

describe('OpenAI provider（mock fetch）', () => {
  test('把 tool calls 转成清单操作，且不把 Key 放进请求体', async () => {
    const calls = []
    const original = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ choices: [{ message: { tool_calls: [
        { function: { name: 'check_items', arguments: JSON.stringify({ item_ids: ['a', 'zzz'] }) } }
      ] } }] }), { status: 200 })
    }
    try {
      const provider = createOpenAIProvider({ OPENAI_API_KEY: 'test-placeholder-not-a-real-key' })
      const raw = await provider.interpret({ text: '头盔好了', items })
      expect(raw.operations).toEqual([{ id: 'a', op: 'check' }, { id: 'zzz', op: 'check' }])
      expect(validateIds(raw)).toEqual(['a'])
      expect(String(calls[0].url)).toMatch(/\/chat\/completions$/)
      const sent = JSON.parse(calls[0].init.body)
      expect(sent.tools.map(t => t.function.name)).toContain('check_items')
      expect(calls[0].init.body).not.toContain('test-placeholder-not-a-real-key')
    } finally {
      globalThis.fetch = original
    }
  })
})

function validateIds(raw) {
  return validateAgentResult(raw, items).operations.map(op => op.id)
}
import { validateAgentResult } from '../docs/assistant-core.js'
