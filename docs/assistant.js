// 语音 / 相机助手界面。通过 bridge 读写清单，所有修改都经确认后写入，并提供撤销。
import { parseLocal, validateAgentResult, validateVisionResult, missingItems } from './assistant-core.js'
import { Capacitor } from '@capacitor/core'

const PROXY_KEY = 'snowboard-checklist:assistant-proxy'
const DEFAULT_PROXY = 'http://127.0.0.1:8787'
const REQUEST_TIMEOUT = 12000

export function proxyUrl() {
  try {
    return (localStorage.getItem(PROXY_KEY) || DEFAULT_PROXY).replace(/\/+$/, '')
  } catch {
    return DEFAULT_PROXY
  }
}

/** @param {string} path @param {any} body */
async function callProxy(path, body) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)
  try {
    const response = await fetch(proxyUrl() + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    if (!response.ok) throw new Error('proxy ' + response.status)
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

/**
 * @param {{
 *  getTrip: () => any,
 *  getItems: () => any[],
 *  apply: (changes: {id: string, checked: boolean}[], message: string) => boolean,
 *  addItem: (name: string) => boolean,
 *  snapshotBefore: () => any,
 *  restore: (snapshot: any) => boolean
 * }} bridge
 */
export function mountAssistant(bridge) {
  const root = document.createElement('div')
  root.id = 'assistant'
  root.innerHTML = [
    '<button type="button" id="assistantOpen" aria-haspopup="dialog" aria-controls="assistantPanel" aria-expanded="false" aria-label="语音与拍照助手">',
    '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg><span>助手</span></button>',
    '<dialog id="assistantPanel" class="assistant-panel" aria-labelledby="assistantTitle">',
    '<div class="assistant-head"><h2 id="assistantTitle">语音与拍照助手</h2><button type="button" id="assistantClose" aria-label="关闭助手">×</button></div>',
    '<p class="assistant-hint">例如：“头盔装好了，雪镜也放进去了”“还差哪些必带的？”。断网时使用本机名称匹配。</p>',
    '<div class="assistant-actions">',
    '<button type="button" id="assistantMic" aria-pressed="false">开始说话</button>',
    '<button type="button" id="assistantPhoto">拍照识别</button>',
    '<button type="button" id="assistantPick">选择图片</button>',
    '</div>',
    '<form id="assistantForm" class="assistant-form"><label for="assistantText">输入指令</label>',
    '<input id="assistantText" autocomplete="off" maxlength="200" placeholder="头盔装好了">',
    '<button type="submit">发送</button></form>',
    '<input type="file" id="assistantCameraInput" accept="image/*" capture="environment" hidden>',
    '<input type="file" id="assistantFileInput" accept="image/*" hidden>',
    '<p id="assistantStatus" class="assistant-status" role="status" aria-live="polite"></p>',
    '<div id="assistantResult" class="assistant-result" hidden></div>',
    '<details class="assistant-settings"><summary>助手设置</summary><label for="assistantProxy">本地代理地址</label>',
    '<input id="assistantProxy" inputmode="url" autocomplete="off"><button type="button" id="assistantProxySave">保存</button>',
    '<p class="assistant-hint">API Key 只保存在本地代理的环境变量中，不会进入 App。</p></details>',
    '</dialog>'
  ].join('')
  document.body.append(root)
  document.querySelector('.dock nav').append(root.querySelector('#assistantOpen'))

  const $ = (sel) => document.querySelector(sel)
  const panel = $('#assistantPanel')
  const status = $('#assistantStatus')
  const result = $('#assistantResult')
  const textInput = /** @type {HTMLInputElement} */ ($('#assistantText'))
  const micButton = $('#assistantMic')
  let lastApplied = null
  let recognition = null
  let requestId = 0

  const context = () => JSON.stringify(bridge.snapshotBefore())
  function isCurrent(expected) {
    if (context() === expected) return true
    clearResult()
    setStatus('清单已有变化，请重新发送指令或识别图片')
    return false
  }

  function setStatus(message) { status.textContent = message }

  function openPanel() {
    panel.showModal()
    $('#assistantOpen').setAttribute('aria-expanded', 'true')
    $('#assistantProxy').value = proxyUrl()
    textInput.focus()
  }
  function closePanel() {
    stopListening()
    requestId++
    panel.close()
    $('#assistantOpen').setAttribute('aria-expanded', 'false')
    $('#assistantOpen').focus()
  }
  $('#assistantOpen').addEventListener('click', openPanel)
  $('#assistantClose').addEventListener('click', closePanel)
  panel.addEventListener('cancel', event => { event.preventDefault(); closePanel() })

  $('#assistantProxySave').addEventListener('click', () => {
    const value = /** @type {HTMLInputElement} */ ($('#assistantProxy')).value.trim()
    if (value) {
      let url
      try { url = new URL(value) } catch { setStatus('请输入有效的 http 或 https 代理地址'); return }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        setStatus('代理地址只支持不含密码、查询或片段的 http / https URL'); return
      }
    }
    try {
      if (value) localStorage.setItem(PROXY_KEY, value)
      else localStorage.removeItem(PROXY_KEY)
      setStatus('代理地址已保存')
    } catch { setStatus('无法保存代理地址') }
  })

  function tripPayload() {
    const trip = bridge.getTrip()
    return {
      trip: { id: trip.id, name: trip.name, kind: trip.kind },
      items: bridge.getItems().map(item => ({ id: item.id, name: item.name, category: item.category, checked: item.checked, essential: !!item.essential }))
    }
  }

  function clearResult() {
    result.hidden = true
    result.replaceChildren()
  }

  function button(label, onClick, cls = '') {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    if (cls) b.className = cls
    b.addEventListener('click', onClick)
    return b
  }

  /** @param {{id: string, checked: boolean}[]} changes @param {string} message */
  function applyChanges(changes, message, expected) {
    if (!isCurrent(expected)) return
    if (!changes.length) { setStatus('没有需要修改的装备'); return }
    const previous = bridge.snapshotBefore()
    if (!bridge.apply(changes, message)) { setStatus('保存失败，清单未修改'); return }
    const snapshot = context()
    lastApplied = () => context() === snapshot && bridge.restore(previous)
    clearResult()
    setStatus(message + '，可点“撤销上次助手操作”恢复')
    result.hidden = false
    result.append(button('撤销上次助手操作', undoLast))
  }

  function undoLast() {
    if (!lastApplied) { setStatus('没有可撤销的助手操作'); return }
    if (!lastApplied()) { setStatus('清单已有其他修改，请在提示条中撤销或手动调整'); return }
    lastApplied = null
    clearResult()
    setStatus('已撤销上次助手操作')
  }

  function showMissing(essentialOnly) {
    const missing = missingItems(bridge.getItems(), essentialOnly)
    clearResult()
    result.hidden = false
    const title = document.createElement('p')
    title.dataset.testid = 'assistant-missing'
    title.textContent = missing.length
      ? (essentialOnly ? '还缺 ' : '还有 ') + missing.length + (essentialOnly ? ' 件必带装备未打包：' : ' 件装备未打包：') + missing.map(item => item.name).join('、')
      : (essentialOnly ? '必带装备已全部打包' : '所有装备已打包')
    result.append(title)
    setStatus('已查询缺项')
  }

  /** 展示待确认的操作 */
  function propose(parsed, source, expected = context()) {
    clearResult()
    if (parsed.intent === 'undo') {
      result.hidden = false
      result.append('撤销上次助手操作？', button('确认撤销', undoLast), button('取消', clearResult))
      return
    }
    if (parsed.intent === 'missing') { showMissing(parsed.essentialOnly); return }
    if (parsed.intent === 'add') {
      result.hidden = false
      const p = document.createElement('p')
      p.textContent = parsed.name ? '清单里添加“' + parsed.name + '”？' : '没有听清要添加的装备'
      result.append(p)
      if (parsed.name) result.append(button('确认添加', () => {
        if (!isCurrent(expected)) return
        const previous = bridge.snapshotBefore()
        const name = parsed.name
        if (bridge.addItem(name)) {
          const snapshot = context()
          lastApplied = () => context() === snapshot && bridge.restore(previous)
          clearResult()
          result.hidden = false
          result.append(button('撤销上次助手操作', undoLast))
          setStatus('已添加 ' + name)
        }
      }), button('取消', clearResult))
      return
    }
    const ops = parsed.operations.filter(op => (op.op === 'check') !== op.checked)
    const unchanged = parsed.operations.filter(op => (op.op === 'check') === op.checked)
    result.hidden = false
    const summary = document.createElement('p')
    summary.dataset.testid = 'assistant-proposal'
    const parts = []
    if (ops.length) parts.push('将' + (ops.every(op => op.op === 'check') ? '勾选' : '修改') + '：' + ops.map(op => op.name + (op.op === 'uncheck' ? '（取消勾选）' : '')).join('、'))
    if (unchanged.length) parts.push('无需修改（状态已一致）：' + unchanged.map(op => op.name).join('、'))
    if (parsed.unmatched?.length) parts.push('没有找到：' + parsed.unmatched.join('、'))
    if (!parts.length && !parsed.ambiguous?.length) parts.push('没有听清要操作的装备，请换个说法或直接输入名称')
    summary.textContent = parts.join('。')
    result.append(summary)

    for (const amb of parsed.ambiguous ?? []) {
      const box = document.createElement('div')
      box.className = 'assistant-ambiguous'
      const label = document.createElement('p')
      label.textContent = '“' + amb.phrase + '”可能是：'
      box.append(label)
      for (const candidate of amb.candidates) {
        box.append(button(candidate.name, () => {
          const item = bridge.getItems().find(entry => entry.id === candidate.id)
          if (!item) return
          propose({ ...parsed, operations: [...parsed.operations, { id: item.id, name: item.name, checked: item.checked, op: amb.op ?? (parsed.intent === 'uncheck' ? 'uncheck' : 'check') }], ambiguous: parsed.ambiguous.filter(entry => entry !== amb) }, source, expected)
        }))
      }
      result.append(box)
    }

    if (ops.length) {
      const changes = ops.map(op => ({ id: op.id, checked: op.op === 'check' }))
      const message = '助手已' + (changes.every(c => c.checked) ? '勾选 ' : '修改 ') + ops.map(op => op.name).join('、')
      result.append(button('确认', () => applyChanges(changes, message, expected), 'primary'), button('取消', () => { clearResult(); setStatus('已取消，清单未修改') }))
    }
    setStatus((source === 'local' ? '本机匹配' : source === 'mock' ? 'mock 代理' : 'AI 代理') + '已解析指令，请确认')
  }

  async function handleText(text) {
    const transcript = String(text ?? '').trim()
    if (!transcript) { setStatus('请先说话或输入指令'); return }
    const items = bridge.getItems()
    const expected = context()
    const id = ++requestId
    clearResult()
    const local = parseLocal(transcript, items)
    if (local.intent === 'undo' || local.intent === 'missing') { propose(local, 'local'); return }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { propose(local, 'local'); return }
    setStatus('正在解析…')
    try {
      const payload = await callProxy('/v1/interpret', { text: transcript, ...tripPayload() })
      if (id !== requestId || !isCurrent(expected)) return
      const checked = validateAgentResult(payload, items)
      if (checked.intent === 'unknown' && !checked.operations.length && !checked.ambiguous.length) { propose(local, 'local'); return }
      propose({ ...checked, essentialOnly: checked.essentialOnly || local.essentialOnly }, payload?.provider === 'mock' ? 'mock' : 'remote')
    } catch {
      if (id !== requestId || !isCurrent(expected)) return
      propose(local, 'local')
    }
  }

  $('#assistantForm').addEventListener('submit', event => {
    event.preventDefault()
    handleText(textInput.value)
  })

  function stopListening() {
    if (recognition) { try { recognition.stop() } catch {} recognition = null }
    micButton.setAttribute('aria-pressed', 'false')
    micButton.textContent = '开始说话'
  }

  micButton.addEventListener('click', () => {
    if (recognition) { stopListening(); return }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) {
      setStatus('当前环境不支持语音识别，请在下方输入指令')
      textInput.focus()
      return
    }
    recognition = new SR()
    recognition.lang = 'zh-CN'
    recognition.interimResults = true
    recognition.continuous = false
    recognition.onresult = event => {
      let transcript = ''
      let final = false
      for (const res of event.results) { transcript += res[0].transcript; if (res.isFinal) final = true }
      textInput.value = transcript
      if (final) { stopListening(); handleText(transcript) }
    }
    recognition.onerror = event => { stopListening(); setStatus('语音识别失败（' + event.error + '），可改用输入指令') }
    recognition.onend = () => { recognition = null; micButton.setAttribute('aria-pressed', 'false'); micButton.textContent = '开始说话' }
    try {
      recognition.start()
      micButton.setAttribute('aria-pressed', 'true')
      micButton.textContent = '停止'
      setStatus('正在听…')
    } catch { stopListening(); setStatus('无法启动语音识别') }
  })

  /** @param {File} file */
  async function recognizeImage(file) {
    if (!file) return
    clearResult()
    const id = ++requestId
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setStatus('识别需要联网，断网时请手动勾选或使用语音 / 文字指令'); return }
    setStatus('正在识别图片…')
    const expected = context()
    const payloadItems = tripPayload()
    try {
      const { image, mime } = await downscale(file)
      const payload = await callProxy('/v1/vision', { image, mime, filename: file.name, ...payloadItems })
      if (id !== requestId || !isCurrent(expected)) return
      const { detections } = validateVisionResult(payload, bridge.getItems())
      showDetections(detections, payload?.provider, expected)
    } catch {
      if (id !== requestId) return
      setStatus('图片识别需要联网且本地代理可用。可以改用文字指令或手动勾选')
    }
  }

  function showDetections(detections, provider, expected) {
    clearResult()
    result.hidden = false
    const pending = detections.filter(det => !det.checked)
    const p = document.createElement('p')
    p.dataset.testid = 'assistant-detections'
    p.textContent = detections.length ? '识别到：' + detections.map(det => det.name + (det.checked ? '（已勾选）' : '')).join('、') : '没有识别出清单中的装备'
    result.append(p)
    if (pending.length) {
      const boxes = pending.map(det => {
        const label = document.createElement('label')
        const input = document.createElement('input')
        input.type = 'checkbox'
        input.checked = det.confidence >= 0.6
        input.dataset.id = det.id
        label.append(input, ' ' + det.name)
        return { label, input, det }
      })
      boxes.forEach(box => result.append(box.label))
      result.append(button('确认勾选所选', () => {
        const chosen = boxes.filter(box => box.input.checked)
        applyChanges(chosen.map(box => ({ id: box.det.id, checked: true })), '助手已勾选 ' + chosen.map(box => box.det.name).join('、'), expected)
      }, 'primary'), button('取消', clearResult))
    }
    setStatus(provider === 'mock' ? 'mock 识别结果，请确认' : '识别完成，请确认')
  }

  /** @param {File} file */
  async function downscale(file) {
    const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(file).catch(() => null) : null
    if (!bitmap) return { image: await fileToBase64(file), mime: file.type }
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return { image: canvas.toDataURL('image/jpeg', 0.8).split(',')[1], mime: 'image/jpeg' }
  }
  /** @param {File} file */
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result).split(',')[1])
      reader.onerror = reject
      reader.readAsDataURL(file)
    })
  }

  async function pickImage(camera) {
    if (!Capacitor.isNativePlatform()) { $(camera ? '#assistantCameraInput' : '#assistantFileInput').click(); return }
    if (!navigator.onLine) { setStatus('图片识别需要联网'); return }
    try {
      const { Camera, MediaTypeSelection } = await import('@capacitor/camera')
      const options = { quality: 80, targetWidth: 1024, targetHeight: 1024 }
      const photo = camera ? await Camera.takePhoto(options) : (await Camera.chooseFromGallery({ ...options, mediaType: MediaTypeSelection.Photo, allowMultipleSelection: false })).results[0]
      if (!photo) { setStatus('未选择图片'); return }
      const blob = await (await fetch(photo.webPath)).blob()
      await recognizeImage(new File([blob], 'gear.jpg', { type: blob.type }))
    } catch { setStatus('未取得图片，请重试或使用文字指令') }
  }
  $('#assistantPhoto').addEventListener('click', () => pickImage(true))
  $('#assistantPick').addEventListener('click', () => pickImage(false))
  for (const id of ['#assistantCameraInput', '#assistantFileInput']) {
    $(id).addEventListener('change', event => {
      const input = /** @type {HTMLInputElement} */ (event.target)
      const file = input.files?.[0]
      input.value = ''
      if (file) recognizeImage(file)
    })
  }

  return { handleText, openPanel }
}
