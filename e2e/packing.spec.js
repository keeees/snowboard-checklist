import { test, expect } from '@playwright/test'
import fs from 'node:fs/promises'

async function saveModal(page) {
  await page.locator('#modalRoot button[type="submit"]').click()
}

async function clickListMenuItem(page, id) {
  await page.locator('#listMenu summary').click()
  await page.locator(`#${id}`).click()
}

test('按包编辑与必带未齐筛选', async ({ page }) => {
  await page.goto('./')

  await page.locator('#groupBy').selectOption('bag')
  await page.getByRole('button', { name: '编辑 单板雪板', exact: true }).click()
  await page.locator('#item-bag').selectOption('行李箱')
  await saveModal(page)

  await page.reload()
  await page.locator('#groupBy').selectOption('bag')
  const suitcase = page.locator('.group').filter({ has: page.getByRole('heading', { name: '行李箱' }) })
  await expect(suitcase.getByLabel('勾选 单板雪板')).toBeVisible()
  await page.locator('[data-filter="essential"]').click()
  await expect(page.locator('.item:not(:has(.must))')).toHaveCount(0)
  await expect(page.getByLabel('勾选 单板雪板')).toBeVisible()
  await page.getByLabel('勾选 单板雪板').click()
  await expect(page.getByLabel('勾选 单板雪板')).toHaveCount(0)
})

test('重置与删除装备后可撤销', async ({ page }) => {
  await page.goto('./')

  await page.getByLabel('勾选 单板雪板').click()
  await expect(page.getByTestId('packed-count')).toHaveText('1')

  page.once('dialog', (dialog) => dialog.accept())
  await clickListMenuItem(page, 'resetBtn')
  await expect(page.locator('#toast')).toContainText('已重置本次勾选')
  await expect(page.getByTestId('packed-count')).toHaveText('0')
  await page.locator('#toast button', { hasText: '撤销' }).click()
  await expect(page.getByTestId('packed-count')).toHaveText('1')

  await page.getByRole('button', { name: '编辑 单板雪板', exact: true }).click()
  page.once('dialog', dialog => dialog.accept())
  await page.locator('#modalRoot button', { hasText: '删除' }).click()
  await expect(page.locator('#toast')).toContainText('装备已删除')
  await expect(page.getByLabel('勾选 单板雪板')).toHaveCount(0)
  await page.locator('#toast button', { hasText: '撤销' }).click()
  await expect(page.getByLabel('勾选 单板雪板')).toBeVisible()
})

test('打开编辑窗后旧撤销不会切换正在编辑的行程', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: '新建行程' }).click()
  await page.getByLabel('行程名称').fill('临时行程')
  await saveModal(page)
  page.once('dialog', dialog => dialog.accept())
  await clickListMenuItem(page, 'deleteTripBtn')
  await expect(page.getByRole('button', { name: '撤销' })).toBeVisible()
  await page.getByLabel('编辑 单板固定器').click()
  await expect(page.locator('#toast button')).toHaveCount(0)
  await page.locator('#item-name').fill('备用固定器')
  await saveModal(page)
  await page.reload()
  await expect(page.locator('#tripTitle')).toHaveText('多日道内滑雪')
  await expect(page.getByLabel('勾选 备用固定器')).toBeVisible()
})

test('损坏本地内容进入只读并支持下载原始数据', async ({ page }, testInfo) => {
  await page.goto('./')
  await page.evaluate(() => localStorage.setItem('snowboard-checklist:v1', '{broken-json'))
  await page.reload()
  await expect(page.locator('#storageAlert')).toBeVisible()
  await expect(page.locator('#storageMessage')).toContainText('原清单无法读取，已暂停保存')

  await page.getByLabel('勾选 单板雪板').click()
  await expect(page.locator('#toast')).toContainText('保存已暂停')

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#downloadOriginal').click(),
  ])
  const outPath = testInfo.outputPath('snowboard-original.json')
  await download.saveAs(outPath)
  expect(await fs.readFile(outPath, 'utf-8')).toBe('{broken-json')
  expect(await page.evaluate(() => localStorage.getItem('snowboard-checklist:v1'))).toBe('{broken-json')
  page.once('dialog', dialog => dialog.accept())
  await page.locator('#startOver').click()
  await page.reload()
  await expect(page.locator('#storageAlert')).toBeHidden()
  await expect(page.getByLabel('勾选 单板雪板')).not.toBeChecked()
})

test('更新离线版本后，只有当前构建接管时才显示就绪', async ({ page, context }) => {
  await page.goto('./?sport=ski')
  await expect(page.locator('#offlineStatus')).toHaveText('离线清单已就绪')
  await page.getByLabel('勾选 雪板 / 固定器', { exact: true }).check()
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('./sw.js?previous-build')
  })
  await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('?previous-build'))
  await page.reload()
  await expect(page.locator('#offlineStatus')).toHaveText('离线清单已就绪')
  const { controller, version, keys } = await page.evaluate(async () => ({
    controller: new URL(navigator.serviceWorker.controller.scriptURL).searchParams.get('app'),
    version: document.querySelector('meta[name="offline-version"]').content,
    keys: await caches.keys()
  }))
  expect(controller).toBe(version)
  expect(keys).toContain('snowpack:' + new URL('./', page.url()).href + ':' + version)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByLabel('勾选 雪板 / 固定器', { exact: true })).toBeChecked()
})

test('Service Worker 断网刷新可勾选并恢复在线', async ({ page, context }) => {
  await page.goto('./')
  await expect(page.locator('#offlineStatus')).toHaveText('离线清单已就绪')

  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#offlineBadge')).toBeVisible()

  await page.getByLabel('勾选 单板雪板').click()
  await expect(page.getByTestId('packed-count')).toHaveText('1')

  await page.reload()
  await expect(page.getByLabel('勾选 单板雪板')).toBeChecked()
  await context.setOffline(false)
  await page.reload()
  await expect(page.locator('#offlineBadge')).toBeHidden()
  await expect(page.getByTestId('packed-count')).toHaveText('1')
})

test('并发打开两页避免互相覆盖', async ({ context }) => {
  const pageA = await context.newPage()
  const pageB = await context.newPage()

  await pageA.goto('./')
  await pageB.goto('./')

  await pageA.getByLabel('勾选 单板雪板').click()
  await expect(pageA.getByTestId('packed-count')).toHaveText('1')

  await pageB.getByLabel('勾选 单板固定器').click()
  await expect(pageB.locator('#storageAlert')).toBeVisible()
  await expect(pageB.locator('#storageMessage')).toContainText('其他页面已更新清单')
  await expect(pageB.locator('#toast')).toContainText('清单已在其他页面更新，本次操作未保存')

  await pageB.locator('#reloadBtn').click()
  await expect(pageB.getByTestId('packed-count')).toHaveText('1')
  await expect(pageB.getByLabel('勾选 单板雪板')).toBeChecked()
})
