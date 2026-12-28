import { test, expect } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

async function startTrip(page) {
  await page.goto('./')
  await page.locator('#adviceBtn').click()
  await page.locator('#trip-name').fill('独立行程')
  await page.locator('#destination').fill('崇礼')
  await page.locator('#departure').fill('2027-01-01')
  await page.locator('#returnDate').fill('2027-01-03')
  await page.getByRole('button', { name: '创建并查看建议' }).click()
  await expect(page.locator('#modalTitle')).toHaveText('打包建议')
}

test('先选同名地点再取预报，只添加选中的装备，重复查询去重并可撤销', async ({ page }) => {
  const urls = []
  await page.route('https://*.open-meteo.com/**', async route => {
    const url = new URL(route.request().url())
    urls.push(url)
    if (url.hostname === 'geocoding-api.open-meteo.com') {
      await route.fulfill({ json: { results: [
        { name: '崇礼', admin1: '四川省', latitude: 30, longitude: 103 },
        { name: '崇礼', admin1: '河北省', latitude: 41, longitude: 115 }
      ] } })
    } else {
      await route.fulfill({ json: { daily: {
        time: ['2027-01-01', '2027-01-02', '2027-01-03'], temperature_2m_min: [-5, -16, -2],
        snowfall_sum: [0, 1, 7], wind_speed_10m_max: [15, 42, 20]
      } } })
    }
  })
  await startTrip(page)
  expect(urls).toHaveLength(0)
  const query = page.getByRole('button', { name: '查询天气' })
  const choose = page.getByRole('button', { name: /河北省/ })
  await query.click()
  await expect(choose).toBeVisible()
  expect(urls).toHaveLength(1)
  await choose.click()
  await expect(page.locator('.advice-status')).toContainText('最低 -16°C')
  expect(urls[1].searchParams.get('latitude')).toBe('41')
  expect(urls.map(url => decodeURIComponent(url.href)).join(' ')).not.toMatch(/2027-01|独立行程|单板/)
  await expect(page.locator('.advice-results input:checked')).toHaveCount(0)
  await page.getByLabel('暖贴', { exact: true }).check()
  await page.getByRole('button', { name: '确认添加 1 件' }).click()
  await expect(page.getByLabel('勾选 暖贴')).not.toBeChecked()
  await expect(page.getByLabel('勾选 低光雪镜片')).toHaveCount(0)
  await page.getByRole('button', { name: '撤销' }).click()
  await expect(page.getByLabel('勾选 暖贴')).toHaveCount(0)
  await page.locator('#adviceBtn').click()
  await query.click()
  await choose.click()
  await page.getByLabel('暖贴', { exact: true }).check()
  await page.getByRole('button', { name: '确认添加 1 件' }).click()
  await page.reload()
  await expect(page.locator('#planSummary')).toContainText('崇礼')
  await page.locator('#adviceBtn').click()
  await query.click()
  await choose.click()
  await expect(page.locator('.advice-status')).toContainText('最大风速 42')
  await expect(page.getByLabel('暖贴', { exact: true })).toHaveCount(0)
  await page.locator('#modalRoot .modal-actions .ghost-btn').click()
  await page.getByRole('button', { name: '多日道内滑雪', exact: true }).click()
  await expect(page.getByLabel('勾选 暖贴')).toHaveCount(0)
})

test('离线或网络失败仅按天数提示，编辑日期取消旧选择', async ({ page, context }) => {
  await page.route('https://*.open-meteo.com/**', route => route.fulfill({ status: 503 }))
  await startTrip(page)
  await page.getByRole('button', { name: '查询天气' }).click()
  await expect(page.locator('.advice-status')).toContainText('天气暂不可用')
  await page.getByLabel('备用排汗内层', { exact: true }).check()
  await page.locator('#returnDate').fill('2026-12-31')
  await expect(page.locator('.advice-results input')).toHaveCount(0)
  await page.getByRole('button', { name: '仅按天数' }).click()
  await expect(page.locator('#toast')).toContainText('不能早于')
  await page.locator('#returnDate').fill('2027-01-05')
  await context.setOffline(true)
  await expect(page.locator('#offlineBadge')).toBeVisible()
  await page.getByRole('button', { name: '查询天气' }).click()
  await expect(page.locator('.advice-status')).toContainText('5 天 · 当前离线')
  await page.getByRole('button', { name: '取消' }).click()
  await expect(page.getByLabel('勾选 备用排汗内层')).toHaveCount(0)
  await expect(page.locator('#planSummary')).toContainText('2027-01-03')
})
