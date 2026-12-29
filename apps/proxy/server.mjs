// 本地 AI 代理：语音指令解析与图片装备识别。只在本机运行，API Key 只从环境变量读取。
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { parseLocal, validateAgentResult, validateVisionResult } from '../../docs/assistant-core.js'

const MAX_BODY = 8 * 1024 * 1024

/** @param {NodeJS.ProcessEnv} env */
export function resolveProvider(env = process.env) {
  const name = (env.AI_PROVIDER || 'openai').toLowerCase()
  if (name === 'mock') return createMockProvider()
  if (name === 'openai') return createOpenAIProvider(env)
  throw new Error('未知的 AI_PROVIDER：' + name)
}

export function createMockProvider() {
  return {
    name: 'mock',
    /** @param {{text: string, items: any[]}} input */
    async interpret({ text, items }) {
      return { ...parseLocal(text, items), provider: 'mock' }
    },
    /** @param {{items: any[], filename?: string, mockDetections?: string[]}} input */
    async vision({ items, filename = '', mockDetections }) {
      const names = Array.isArray(mockDetections) ? mockDetections : filename.replace(/\.[a-z0-9]+$/i, '').split(/[_\-+,，\s]+/)
      const detections = []
      for (const raw of names) {
        const label = String(raw).trim()
        if (!label) continue
        const hit = items.find(item => item.name === label) ?? items.find(item => item.name.includes(label) && label.length >= 2)
        if (hit) detections.push({ id: hit.id, label, confidence: 0.9 })
      }
      return { detections, provider: 'mock' }
    }
  }
}

/** @param {NodeJS.ProcessEnv} env */
export function createOpenAIProvider(env = process.env) {
  const base = (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '')
  const model = env.OPENAI_MODEL || 'gpt-4.1-mini'
  const visionModel = env.OPENAI_VISION_MODEL || model
  const key = () => env.OPENAI_API_KEY || ''

  async function chat(body) {
    if (!key()) {
      const error = new Error('OPENAI_API_KEY 未配置')
      error.code = 'NO_KEY'
      throw error
    }
    const response = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    })
    if (!response.ok) throw new Error('OpenAI 请求失败：' + response.status)
    return response.json()
  }

  const tools = [
    { type: 'function', function: { name: 'check_items', description: '把用户已经装好/带好的装备标记为已打包', parameters: { type: 'object', properties: { item_ids: { type: 'array', items: { type: 'string' } } }, required: ['item_ids'] } } },
    { type: 'function', function: { name: 'uncheck_items', description: '取消装备的已打包标记', parameters: { type: 'object', properties: { item_ids: { type: 'array', items: { type: 'string' } } }, required: ['item_ids'] } } },
    { type: 'function', function: { name: 'list_missing', description: '用户询问还缺哪些装备', parameters: { type: 'object', properties: { essential_only: { type: 'boolean' } } } } },
    { type: 'function', function: { name: 'undo_last', description: '撤销上一次助手操作', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'add_item', description: '清单中没有该装备时，提议新增', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } } },
    { type: 'function', function: { name: 'ask_clarification', description: '说法对应多件装备或无法确定时，列出候选请用户选择', parameters: { type: 'object', properties: { phrase: { type: 'string' }, item_ids: { type: 'array', items: { type: 'string' } } }, required: ['phrase', 'item_ids'] } } }
  ]

  return {
    name: 'openai',
    async interpret({ text, items }) {
      const data = await chat({
        model,
        temperature: 0,
        messages: [
          { role: 'system', content: '你是滑雪装备清单助手。根据用户的中文口语指令调用工具。只能使用清单中给出的 id。"还没装""不用带"不是勾选。一句话提到多件装备时全部包含。无法确定时调用 ask_clarification。' },
          { role: 'user', content: JSON.stringify({ instruction: text, items: items.map(item => ({ id: item.id, name: item.name, category: item.category, checked: item.checked })) }) }
        ],
        tools,
        tool_choice: 'auto'
      })
      const calls = data?.choices?.[0]?.message?.tool_calls ?? []
      const out = { intent: 'unknown', operations: [], ambiguous: [], unmatched: [], essentialOnly: false }
      for (const call of calls) {
        const args = JSON.parse(call.function.arguments)
        const ids = Array.isArray(args.item_ids) ? args.item_ids : []
        switch (call.function?.name) {
          case 'check_items': out.intent = 'check'; out.operations.push(...ids.map(id => ({ id, op: 'check' }))); break
          case 'uncheck_items': if (out.intent === 'unknown') out.intent = 'uncheck'; out.operations.push(...ids.map(id => ({ id, op: 'uncheck' }))); break
          case 'list_missing': out.intent = 'missing'; out.essentialOnly = args.essential_only === true; break
          case 'undo_last': out.intent = 'undo'; break
          case 'add_item': out.intent = 'add'; out.name = String(args.name ?? ''); break
          case 'ask_clarification': out.ambiguous.push({ phrase: String(args.phrase ?? ''), candidates: ids }); break
        }
      }
      return { ...out, provider: 'openai' }
    },
    async vision({ image, mime = 'image/jpeg', items }) {
      const data = await chat({
        model: visionModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: '识别图片中出现的滑雪装备，并对应到清单中的装备。只返回 JSON：{"detections":[{"id":"清单id","label":"图片中的名称","confidence":0到1}]}。不在清单中的物品不要返回。' },
          { role: 'user', content: [
            { type: 'text', text: JSON.stringify(items.map(item => ({ id: item.id, name: item.name }))) },
            { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + image } }
          ] }
        ]
      })
      const parsed = JSON.parse(data.choices[0].message.content)
      return { ...parsed, provider: 'openai' }
    }
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY) { reject(Object.assign(new Error('请求过大'), { status: 413 })); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (size > MAX_BODY) return
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) } catch { reject(Object.assign(new Error('JSON 格式错误'), { status: 400 })) }
    })
    req.on('error', reject)
  })
}

function sanitizeItems(items) {
  if (!Array.isArray(items) || items.length > 1000 || items.some(item => !item || typeof item.id !== 'string' || typeof item.name !== 'string')) {
    throw Object.assign(new Error('items 必须是装备数组（最多 1000 件）'), { status: 400 })
  }
  return items
    .map(item => ({ id: item.id, name: item.name.slice(0, 500), category: typeof item.category === 'string' ? item.category : '', checked: item.checked === true, essential: item.essential === true }))
}

/** @param {{provider?: any, env?: NodeJS.ProcessEnv}} options */
export function createProxy(options = {}) {
  const env = options.env ?? process.env
  const provider = options.provider ?? resolveProvider(env)
  const allowed = (env.PROXY_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
  return createServer(async (req, res) => {
    const origin = req.headers.origin
    const localOrigin = origin && /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|capacitor:\/\/localhost|https:\/\/keeees\.github\.io)$/.test(origin)
    const allowOrigin = origin && (allowed.length ? allowed.includes(origin) : localOrigin) ? origin : null
    if (allowOrigin) res.setHeader('access-control-allow-origin', allowOrigin)
    res.setHeader('vary', 'origin')
    res.setHeader('access-control-allow-headers', 'content-type')
    res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS')
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)) }
    if (origin && !allowOrigin) return send(403, { error: '代理不允许该 Origin' })
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true, provider: provider.name, configured: provider.name !== 'openai' || Boolean(env.OPENAI_API_KEY) })
    if (req.method !== 'POST' || !['/v1/interpret', '/v1/vision'].includes(url.pathname)) return send(404, { error: 'not found' })
    try {
      const body = await readBody(req)
      if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: '请求必须是 JSON 对象' })
      const items = sanitizeItems(body.items)
      if (url.pathname === '/v1/interpret') {
        if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 500) return send(400, { error: 'text 必须是 1–500 字的字符串' })
        const raw = await provider.interpret({ text: body.text.trim(), items })
        return send(200, { ...validateAgentResult(raw, items), provider: provider.name })
      }
      if (typeof body.image !== 'string' && provider.name !== 'mock') return send(400, { error: 'image 必须是 base64 字符串' })
      if (body.image !== undefined && (typeof body.image !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.image))) return send(400, { error: 'image 必须是非空 base64 字符串' })
      if (body.mime !== undefined && !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(body.mime)) return send(400, { error: '不支持的图片格式' })
      const raw = await provider.vision({ image: body.image, mime: typeof body.mime === 'string' ? body.mime : 'image/jpeg', filename: typeof body.filename === 'string' ? body.filename : '', mockDetections: body.mockDetections, items })
      return send(200, { ...validateVisionResult(raw, items), provider: provider.name })
    } catch (error) {
      const status = error?.code === 'NO_KEY' ? 503 : error?.status ?? 502
      return send(status, { error: status === 503 ? 'OPENAI_API_KEY 未配置' : status < 500 ? error.message : '代理处理失败', fallback: 'local' })
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = '127.0.0.1'
  const port = Number(process.env.PROXY_PORT || 8787)
  const server = createProxy()
  server.listen(port, host, () => {
    const provider = (process.env.AI_PROVIDER || 'openai').toLowerCase()
    console.log('Snowpack 本地代理 http://' + host + ':' + port + ' provider=' + provider + (provider === 'openai' && !process.env.OPENAI_API_KEY ? ' (OPENAI_API_KEY 未设置，AI 请求会返回 503，客户端改用本机匹配)' : ''))
  })
}
