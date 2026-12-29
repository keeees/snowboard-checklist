// 语音 / 文字指令的本地解析与装备名称匹配。无 DOM 依赖，浏览器、代理服务和单元测试共用。

/** @typedef {{id: string, name: string, category?: string, checked: boolean, essential?: boolean}} GearItem */
/** @typedef {{type: 'check'|'uncheck'|'missing'|'undo'|'add'|'unknown', targets: string[], essentialOnly: boolean, name?: string}} LocalIntent */

const ALIASES = new Map(Object.entries({
  '雪仗': '雪杖',
  'bindings': '固定器',
  '固定器': '固定器',
  '头盔帽': '头盔',
  '护目镜': '雪镜',
  '风镜': '雪镜',
  '手机充电宝': '手机与充电宝',
  '充电宝': '充电宝',
  '袜子': '袜',
  'beacon': '信标',
  '雪崩beacon': '雪崩信标'
}))

const FILLERS = ['帮我', '请', '我已经', '已经', '我', '把', '将', '了', '啦', '哦', '啊', '吧', '呢', '好了', '完成', '搞定', '装好', '放好', '带好', '放进', '放入', '装进', '装入', '塞进', '打包好', '打包', '收拾好', '带上', '带了', '带', '放了', '放', '装了', '进去', '进来', '勾选', '勾上', '打勾', '标记', '也', '都', '还有', '以及', '和', '跟', '与', '再', '然后', '现在']

/** @param {string} text */
export function normalizeName(text) {
  let value = String(text ?? '').toLowerCase().normalize('NFKC')
  value = value.replace(/[\s,，。.!！?？、;；:："'“”‘’()（）\[\]【】]/g, '')
  for (const [from, to] of ALIASES) value = value.split(from).join(to)
  return value
}

/** @param {string} a @param {string} b */
export function editDistance(a, b) {
  const rows = a.length + 1
  const cols = b.length + 1
  /** @type {number[]} */
  let prev = Array.from({ length: cols }, (_, i) => i)
  for (let i = 1; i < rows; i++) {
    const cur = [i]
    for (let j = 1; j < cols; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[cols - 1]
}

/** @param {string} phrase */
function stripFillers(phrase) {
  let value = phrase
  let changed = true
  while (changed) {
    changed = false
    for (const filler of FILLERS) {
      if (value.startsWith(filler) && value.length > filler.length) { value = value.slice(filler.length); changed = true }
      if (value.endsWith(filler) && value.length > filler.length) { value = value.slice(0, -filler.length); changed = true }
    }
  }
  return value
}

const CLAUSE_SEPARATOR = /还有|以及|和|跟|与|、|，|,|；|;|然后|再把/

/**
 * 把一句话拆成若干装备短语。
 * @param {string} text
 */
export function splitPhrases(text) {
  return String(text ?? '')
    .split(CLAUSE_SEPARATOR)
    .map(part => stripFillers(normalizeName(part)))
    .filter(part => part.length > 0)
}

/**
 * 为短语找出候选装备，按得分排序。
 * @param {string} phrase
 * @param {GearItem[]} items
 * @returns {{item: GearItem, score: number}[]}
 */
export function rankCandidates(phrase, items) {
  const p = normalizeName(phrase)
  if (!p) return []
  const scored = items.map(item => {
    const name = normalizeName(item.name)
    const parts = name.split(/[\/]/).filter(Boolean)
    let score = 0
    if (name === p || parts.includes(p)) score = 1
    else if (name.includes(p)) score = 0.8 + 0.15 * (p.length / name.length)
    else if (p.includes(name)) score = 0.75 + 0.15 * (name.length / p.length)
    else if (parts.some(part => part.includes(p) || p.includes(part))) score = 0.72
    else {
      const distance = editDistance(p, name)
      const similarity = 1 - distance / Math.max(p.length, name.length)
      if (similarity >= 0.6) score = 0.5 + 0.2 * similarity
    }
    return { item, score }
  }).filter(entry => entry.score > 0)
  scored.sort((a, b) => b.score - a.score || a.item.name.length - b.item.name.length)
  return scored
}

/**
 * 解析短语：唯一命中、多个候选（需澄清）或无匹配。
 * @param {string} phrase
 * @param {GearItem[]} items
 */
export function resolvePhrase(phrase, items) {
  const ranked = rankCandidates(phrase, items)
  if (!ranked.length) return { status: /** @type {const} */ ('none'), phrase, candidates: [] }
  const exact = ranked.filter(entry => entry.score === 1)
  if (exact.length === 1) return { status: /** @type {const} */ ('match'), phrase, item: exact[0].item, candidates: [exact[0].item] }
  const [best, second] = ranked
  if (!second || best.score - second.score >= 0.08) {
    return { status: /** @type {const} */ ('match'), phrase, item: best.item, candidates: [best.item] }
  }
  const candidates = ranked.filter(entry => best.score - entry.score < 0.08).map(entry => entry.item)
  return { status: /** @type {const} */ ('ambiguous'), phrase, candidates }
}

const MISSING_RE = /(还差|还缺|缺什么|缺哪些|哪些没|什么没|剩下|剩余|missing|left)/
const UNDO_RE = /^(撤销|撤回|取消上一步|undo)/
const UNCHECK_RE = /(取消勾选|取消|不带|不用带|拿出来|取出|去掉|移除|没放|还没装好|还没装|没有装|没装好|没装|没有带|没带|未装|未带|uncheck)/
const ADD_RE = /^(添加|加上|新增|加一个|加一件)/
const CHECK_HINT_RE = /(装好|放好|带好|放进|放入|装进|装入|塞进|打包|收拾|带上|带了|放了|装了|勾选|勾上|打勾|好了|完成|搞定|已带|check)/

/**
 * 本地意图识别（离线兜底，也用于 mock provider）。
 * @param {string} text
 * @param {GearItem[]} items
 */
export function parseLocal(text, items) {
  const raw = String(text ?? '').trim()
  const compact = normalizeName(raw)
  if (UNDO_RE.test(compact)) return result('undo', [], false, raw, items)
  if (MISSING_RE.test(compact) && !CHECK_HINT_RE.test(compact)) {
    return result('missing', [], /必带|必须|必需/.test(compact), raw, items)
  }
  if (ADD_RE.test(compact)) {
    const name = compact.replace(ADD_RE, '')
    return { intent: 'add', name, operations: [], ambiguous: [], unmatched: [], essentialOnly: false, transcript: raw }
  }
  const parsed = result('check', [], false, raw, items)
  for (const phrase of raw.split(CLAUSE_SEPARATOR).map(normalizeName)) {
    const type = UNCHECK_RE.test(phrase) ? 'uncheck' : 'check'
    const body = type === 'uncheck' ? phrase.replace(UNCHECK_RE, '') : phrase
    const part = result(type, splitPhrases(body), false, raw, items)
    parsed.operations.push(...part.operations)
    parsed.ambiguous.push(...part.ambiguous)
    parsed.unmatched.push(...part.unmatched)
  }
  if (parsed.operations.length ? parsed.operations.every(op => op.op === 'uncheck') : UNCHECK_RE.test(compact)) parsed.intent = 'uncheck'
  return parsed
}

/**
 * @param {'check'|'uncheck'|'missing'|'undo'} intent
 * @param {string[]} phrases
 * @param {boolean} essentialOnly
 * @param {string} transcript
 * @param {GearItem[]} items
 */
function result(intent, phrases, essentialOnly, transcript, items) {
  /** @type {{id: string, name: string, checked: boolean, op: 'check'|'uncheck'}[]} */
  const operations = []
  /** @type {{phrase: string, op: string, candidates: {id: string, name: string}[]}[]} */
  const ambiguous = []
  /** @type {string[]} */
  const unmatched = []
  for (const phrase of phrases) {
    const resolved = resolvePhrase(phrase, items)
    if (resolved.status === 'match' && resolved.item) {
      if (!operations.some(op => op.id === resolved.item?.id)) {
        operations.push({ id: resolved.item.id, name: resolved.item.name, checked: resolved.item.checked, op: intent })
      }
    } else if (resolved.status === 'ambiguous') {
      ambiguous.push({ phrase, op: intent, candidates: resolved.candidates.map(item => ({ id: item.id, name: item.name })) })
    } else {
      unmatched.push(phrase)
    }
  }
  return { intent, operations, ambiguous, unmatched, essentialOnly, transcript }
}

/**
 * 校验来自模型 / 代理的结果，只保留属于当前清单的 id。
 * @param {any} payload
 * @param {GearItem[]} items
 */
export function validateAgentResult(payload, items) {
  const byId = new Map(items.map(item => [item.id, item]))
  const intents = new Set(['check', 'uncheck', 'missing', 'undo', 'add', 'unknown'])
  const intent = intents.has(payload?.intent) ? payload.intent : 'unknown'
  /** @type {{id: string, name: string, checked: boolean, op: 'check'|'uncheck'}[]} */
  const operations = []
  const rejected = []
  for (const op of Array.isArray(payload?.operations) ? payload.operations : []) {
    const item = byId.get(op?.id)
    const kind = op?.op === 'uncheck' ? 'uncheck' : op?.op === 'check' ? 'check' : null
    if (!item || !kind) { rejected.push(op?.id ?? null); continue }
    if (!operations.some(entry => entry.id === item.id)) operations.push({ id: item.id, name: item.name, checked: item.checked, op: kind })
  }
  const ambiguous = (Array.isArray(payload?.ambiguous) ? payload.ambiguous : []).map((entry) => ({
    phrase: String(entry?.phrase ?? ''),
    candidates: (Array.isArray(entry?.candidates) ? entry.candidates : [])
      .map((c) => byId.get(typeof c === 'string' ? c : c?.id))
      .filter(Boolean)
      .map((item) => ({ id: item.id, name: item.name }))
  })).filter((entry) => entry.candidates.length)
  return {
    intent,
    operations,
    ambiguous,
    unmatched: (Array.isArray(payload?.unmatched) ? payload.unmatched : []).map(String),
    essentialOnly: payload?.essentialOnly === true,
    rejected,
    message: typeof payload?.message === 'string' ? payload.message : '',
    name: typeof payload?.name === 'string' ? payload.name : undefined
  }
}

/**
 * 校验视觉识别结果。
 * @param {any} payload
 * @param {GearItem[]} items
 */
export function validateVisionResult(payload, items) {
  const byId = new Map(items.map(item => [item.id, item]))
  const detections = []
  for (const det of Array.isArray(payload?.detections) ? payload.detections : []) {
    const item = byId.get(det?.id)
    if (!item || detections.some(d => d.id === item.id)) continue
    const confidence = Number(det?.confidence)
    detections.push({ id: item.id, name: item.name, checked: item.checked, confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0.5, label: typeof det?.label === 'string' ? det.label : item.name })
  }
  return { detections }
}

/**
 * 缺项列表。
 * @param {GearItem[]} items
 * @param {boolean} essentialOnly
 */
export function missingItems(items, essentialOnly) {
  return items.filter(item => !item.checked && (!essentialOnly || item.essential))
}
