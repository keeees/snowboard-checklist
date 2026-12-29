import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import html from '../docs/index.html?raw'
import { Capacitor } from '@capacitor/core'
import { Camera, MediaTypeSelection } from '@capacitor/camera'

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: vi.fn(() => false) } }))
vi.mock('@capacitor/camera', () => ({
  Camera: { takePhoto: vi.fn(), chooseFromGallery: vi.fn() }, MediaTypeSelection: { Photo: 0 }
}))

const find = selector => document.querySelector(selector)
const click = selector => find(selector).click()
const helmet = () => find('input[aria-label="勾选 头盔"]')
const goggles = () => find('input[aria-label="勾选 雪镜"]')
const status = () => find('#assistantStatus').textContent
const resultButton = name => [...find('#assistantResult').querySelectorAll('button')].find(button => button.textContent === name)

async function say(text) {
  find('#assistantText').value = text
  find('#assistantForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await vi.waitFor(() => expect(status()).not.toBe('正在解析…'))
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  Capacitor.isNativePlatform.mockReturnValue(false)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Proxy unavailable')))
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  localStorage.clear()
  history.replaceState(null, '', '/?preset=ski-xinjiang')
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
  await import('../docs/app.js')
  click('#assistantOpen')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  history.replaceState(null, '', '/')
})

test('确认与助手撤销立即重绘复选框并持久保存', async () => {
  await say('头盔装好了，雪镜也放进去了')
  expect(helmet().checked).toBe(false)
  resultButton('确认').click()
  expect(helmet().checked).toBe(true)
  expect(goggles().checked).toBe(true)
  resultButton('撤销上次助手操作').click()
  expect(helmet().checked).toBe(false)
  expect(goggles().checked).toBe(false)
  const saved = JSON.parse(localStorage.getItem('snowboard-checklist:v1'))
  const trip = saved.trips.find(entry => entry.id === saved.activeId)
  expect(trip.items.filter(item => ['头盔', '雪镜'].includes(item.name)).map(item => item.checked)).toEqual([false, false])
  expect(status()).toBe('已撤销上次助手操作')
})

test('提示条的撤销也立即重绘', async () => {
  await say('头盔装好了')
  resultButton('确认').click()
  expect(helmet().checked).toBe(true)
  click('#toast button')
  expect(helmet().checked).toBe(false)
})

test('助手初始化不影响新建、模板、复制与重载后的行程标题', async () => {
  click('#assistantClose')
  click('#addTripBtn')
  find('#trip-name').value = '崇礼周末'
  click('#modalRoot button[type=submit]')
  expect(find('#tripTitle').textContent).toBe('崇礼周末')
  click('#saveTemplateBtn')
  find('#template-name').value = '常用套装'
  click('#modalRoot button[type=submit]')
  click('#addTripBtn')
  find('#trip-name').value = '第二次出发'
  click('#modalRoot button[type=submit]')
  click('#cloneTripBtn')
  expect(find('#tripTitle').textContent).toBe('第二次出发（副本）')
  vi.resetModules()
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
  await import('../docs/app.js')
  expect(find('#tripTitle').textContent).toBe('第二次出发（副本）')
})

test('口述撤销先展示确认，确认前不改清单', async () => {
  await say('头盔装好了')
  resultButton('确认').click()
  await say('撤销')
  expect(helmet().checked).toBe(true)
  resultButton('确认撤销').click()
  expect(helmet().checked).toBe(false)
})

test('选择多义候选保留同句的明确操作，取消勾选不变成勾选', async () => {
  await say('头盔装好了，手套装好了')
  click('.assistant-ambiguous button')
  expect(find('[data-testid=assistant-proposal]').textContent).toContain('头盔')
  resultButton('确认').click()
  expect(helmet().checked).toBe(true)
  const glove = [...document.querySelectorAll('.item input')].find(input => input.checked && input !== helmet())
  await say('取消勾选手套')
  const choice = [...document.querySelectorAll('.assistant-ambiguous button')].find(button => glove.getAttribute('aria-label') === '勾选 ' + button.textContent)
  choice.click()
  resultButton('确认').click()
  expect(find('[aria-label="' + glove.getAttribute('aria-label') + '"]').checked).toBe(false)
  expect(helmet().checked).toBe(true)
})

test('清单修改后旧确认与旧助手撤销不能覆盖新内容', async () => {
  await say('头盔装好了')
  goggles().click()
  resultButton('确认').click()
  expect(helmet().checked).toBe(false)
  expect(goggles().checked).toBe(true)
  expect(status()).toContain('清单已有变化')
  await say('头盔装好了')
  resultButton('确认').click()
  goggles().click()
  resultButton('撤销上次助手操作').click()
  expect(helmet().checked).toBe(true)
  expect(goggles().checked).toBe(false)
  expect(status()).toContain('清单已有其他修改')
})

test('较晚返回的旧请求不能覆盖新查询结果', async () => {
  let resolve
  fetch.mockReturnValueOnce(new Promise(done => { resolve = done }))
  find('#assistantText').value = '头盔'
  find('#assistantForm').dispatchEvent(new Event('submit', { cancelable: true }))
  await say('还差哪些必带的？')
  resolve(new Response(JSON.stringify({ intent: 'check', operations: [{ id: 'ski-xinjiang-6', op: 'check' }] })))
  await new Promise(done => setTimeout(done, 0))
  expect(find('[data-testid=assistant-missing]').textContent).toContain('必带装备未打包')
  expect(resultButton('确认')).toBeUndefined()
})

test('SpeechRecognition 使用 zh-CN，最终转写仍需确认', async () => {
  let recognition
  vi.stubGlobal('SpeechRecognition', class {
    constructor() { recognition = this }
    start() {}
    stop() {}
  })
  click('#assistantMic')
  expect(recognition.lang).toBe('zh-CN')
  const transcript = [{ transcript: '头盔装好了' }]
  transcript.isFinal = true
  recognition.onresult({ results: [transcript] })
  await vi.waitFor(() => expect(resultButton('确认')).toBeDefined())
  expect(helmet().checked).toBe(false)
  resultButton('确认').click()
  expect(helmet().checked).toBe(true)
})

test.each(['#assistantPhoto', '#assistantPick'])('原生相机/相册 %s 使用 Camera 9 API 并等待确认', async selector => {
  Capacitor.isNativePlatform.mockReturnValue(true)
  Camera.takePhoto.mockResolvedValue({ webPath: 'native-photo', saved: false, type: 0 })
  Camera.chooseFromGallery.mockResolvedValue({ results: [{ webPath: 'native-photo', saved: false, type: 0 }] })
  fetch.mockImplementation(async url => url === 'native-photo'
    ? { blob: async () => new Blob(['photo'], { type: 'image/jpeg' }) }
    : new Response(JSON.stringify({ provider: 'mock', detections: [{ id: 'ski-xinjiang-6', confidence: 0.95 }] })))
  click(selector)
  await vi.waitFor(() => expect(find('[data-testid=assistant-detections]')).not.toBeNull())
  if (selector === '#assistantPhoto') expect(Camera.takePhoto).toHaveBeenCalledWith(expect.objectContaining({ targetWidth: 1024 }))
  else expect(Camera.chooseFromGallery).toHaveBeenCalledWith(expect.objectContaining({ mediaType: MediaTypeSelection.Photo, allowMultipleSelection: false }))
  expect(helmet().checked).toBe(false)
  resultButton('确认勾选所选').click()
  expect(helmet().checked).toBe(true)
})
