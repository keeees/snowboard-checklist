import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const proxyHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type',
  'access-control-allow-methods': 'POST, OPTIONS'
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=', 'base64')

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snowboard-checklist:assistant-proxy', 'http://127.0.0.1:8788'))
})

async function openAssistant(page) {
  await page.locator('#assistantOpen').click()
  await expect(page.locator('#assistantPanel')).toBeVisible()
}
async function say(page, text) {
  await page.locator('#assistantText').fill(text)
  await page.locator('#assistantForm button[type=submit]').click()
}
async function skiTrip(page) {
  await page.goto('./?preset=ski-xinjiang')
}

test.describe('代理不可用', () => {
  test.use({ serviceWorkers: 'block' })
  test('代理不可用时用本机匹配：语音指令需确认后才勾选并持久保存', async ({ page }) => {
    await page.route('**/v1/interpret', route => route.abort())
    await skiTrip(page)
    await openAssistant(page)
    await say(page, '头盔装好了，雪镜也放进去了')
    await expect(page.locator('#assistantStatus')).toContainText('本机匹配')
    await expect(page.getByTestId('assistant-proposal')).toContainText('头盔、雪镜')
    await expect(page.getByLabel('勾选 头盔', { exact: true })).not.toBeChecked()
    await page.getByRole('button', { name: '确认', exact: true }).click()
    await expect(page.getByLabel('勾选 头盔', { exact: true })).toBeChecked()
    await expect(page.getByLabel('勾选 雪镜', { exact: true })).toBeChecked()
    await page.reload()
    await expect(page.getByLabel('勾选 头盔', { exact: true })).toBeChecked()
    await expect(page.getByLabel('勾选 雪镜', { exact: true })).toBeChecked()
  })
})

test('助手入口在 dock 内，窄屏对话框可键盘退出且通过无障碍扫描', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 630 })
  await skiTrip(page)
  await expect(page.locator('.dock nav #assistantOpen')).toBeVisible()
  await openAssistant(page)
  await expect(page.locator('#assistantText')).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map(v => [v.id, v.nodes[0].target])).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.locator('#assistantPanel')).not.toBeVisible()
  await expect(page.locator('#assistantOpen')).toBeFocused()
})

test('不支持 SpeechRecognition 时可改用文字输入', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = undefined
    window.webkitSpeechRecognition = undefined
  })
  await page.route('**/v1/interpret', route => route.abort())
  await skiTrip(page)
  await openAssistant(page)
  await page.locator('#assistantMic').click()
  await expect(page.locator('#assistantStatus')).toContainText('不支持语音识别')
  await expect(page.locator('#assistantText')).toBeFocused()
  await say(page, '头盔装好了')
  await expect(page.getByLabel('勾选 头盔', { exact: true })).not.toBeChecked()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByLabel('勾选 头盔', { exact: true })).toBeChecked()
})

test('取消确认不会修改清单', async ({ page }) => {
  await skiTrip(page)
  await openAssistant(page)
  await say(page, '头盔装好了')
  await page.locator('#assistantResult').getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.getByLabel('勾选 头盔', { exact: true })).not.toBeChecked()
})

test('助手勾选后可以撤销', async ({ page }) => {
  await skiTrip(page)
  await openAssistant(page)
  await say(page, '头盔装好了')
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByLabel('勾选 头盔', { exact: true })).toBeChecked()
  await page.getByRole('button', { name: '撤销上次助手操作' }).click()
  await expect(page.getByLabel('勾选 头盔', { exact: true })).not.toBeChecked()
})

test('多义说法列出候选，选择后确认', async ({ page }) => {
  await skiTrip(page)
  await openAssistant(page)
  await say(page, '手套装好了')
  const choice = page.locator('.assistant-ambiguous button').first()
  await expect(choice).toBeVisible()
  const name = await choice.textContent()
  await choice.click()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByLabel('勾选 ' + name, { exact: true })).toBeChecked()
})

test('询问还差哪些必带装备', async ({ page }) => {
  await skiTrip(page)
  await openAssistant(page)
  await say(page, '还差哪些必带的？')
  await expect(page.getByTestId('assistant-missing')).toContainText('必带装备未打包')
  await expect(page.getByTestId('assistant-missing')).toContainText('雪崩信标')
})

test.describe('代理与图片结果', () => {
  test.use({ serviceWorkers: 'block' })
  test('mock 代理返回的结果经过校验后确认勾选', async ({ page }) => {
    await page.route('**/v1/interpret', route => route.fulfill({ headers: proxyHeaders, json: { provider: 'mock', intent: 'check', operations: [{ id: 'ski-xinjiang-6', op: 'check' }, { id: 'bogus', op: 'check' }] } }))
    await skiTrip(page)
    await openAssistant(page)
    await say(page, '头盔')
    await expect(page.locator('#assistantStatus')).toContainText('mock 代理')
    await expect(page.getByTestId('assistant-proposal')).toContainText('头盔')
    await page.getByRole('button', { name: '确认', exact: true }).click()
    await expect(page.getByLabel('勾选 头盔', { exact: true })).toBeChecked()
  })

  test('真实本机 mock 代理跨域解析后确认写入并可撤销', async ({ page }) => {
    await skiTrip(page)
    await openAssistant(page)
    await say(page, '头盔装好了，雪镜也放进去了')
    await expect(page.locator('#assistantStatus')).toContainText('mock 代理')
    await expect(page.getByLabel('勾选 头盔', { exact: true })).not.toBeChecked()
    await page.getByRole('button', { name: '确认', exact: true }).click()
    await expect(page.getByLabel('勾选 头盔', { exact: true })).toBeChecked()
    await expect(page.getByLabel('勾选 雪镜', { exact: true })).toBeChecked()
    await page.getByRole('button', { name: '撤销上次助手操作' }).click()
    await expect(page.getByLabel('勾选 头盔', { exact: true })).not.toBeChecked()
    await expect(page.getByLabel('勾选 雪镜', { exact: true })).not.toBeChecked()
  })

  test('拍照识别（mock）需确认后批量勾选', async ({ page }) => {
    await page.route('**/v1/vision', route => route.fulfill({ headers: proxyHeaders, json: { provider: 'mock', detections: [{ id: 'ski-xinjiang-6', label: '头盔', confidence: 0.95 }, { id: 'ski-xinjiang-7', label: '雪镜', confidence: 0.9 }] } }))
    await skiTrip(page)
    await openAssistant(page)
    await page.locator('#assistantFileInput').setInputFiles({ name: 'gear.png', mimeType: 'image/png', buffer: png })
    await expect(page.getByTestId('assistant-detections')).toContainText('头盔、雪镜')
    await expect(page.getByLabel('勾选 头盔', { exact: true })).not.toBeChecked()
    await page.getByRole('button', { name: '确认勾选所选' }).click()
    await expect(page.getByLabel('勾选 头盔', { exact: true })).toBeChecked()
    await expect(page.getByLabel('勾选 雪镜', { exact: true })).toBeChecked()
  })
})

test('断网时仍可用文字指令勾选，拍照识别提示需要联网', async ({ page, context }) => {
  await skiTrip(page)
  await expect(page.locator('#offlineStatus')).toHaveText('离线清单已就绪')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.reload()
  await openAssistant(page)
  await say(page, '头盔装好了')
  await expect(page.locator('#assistantStatus')).toContainText('本机匹配')
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByLabel('勾选 头盔', { exact: true })).toBeChecked()
  await page.locator('#assistantFileInput').setInputFiles({ name: 'gear.png', mimeType: 'image/png', buffer: png })
  await expect(page.locator('#assistantStatus')).toContainText('需要联网')
  await context.setOffline(false)
})
