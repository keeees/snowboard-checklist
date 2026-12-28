import { test, expect } from '@playwright/test'

test('从双板链接进入并打包后，刷新保留引导直到主动完成', async ({ page }) => {
  await page.goto('./?sport=ski')
  const prompt = page.locator('#guidePrompt')
  await expect(prompt).toBeVisible()
  await page.getByLabel('勾选 雪板 / 固定器', { exact: true }).check()
  await page.reload()
  await expect(prompt).toBeVisible()
  await page.locator('#startGuide').click()
  await page.getByRole('button', { name: '下一步' }).click()
  await page.getByRole('button', { name: '下一步' }).click()
  await page.getByRole('button', { name: '完成' }).click()
  await page.reload()
  await expect(prompt).toBeHidden()
  await expect(page.getByLabel('勾选 雪板 / 固定器', { exact: true })).toBeChecked()
})

test('首次引导跳过、重看完成与分组详情勾选持久化', async ({ page }) => {
  await page.goto('./')

  const guidePrompt = page.locator('#guidePrompt')
  await expect(guidePrompt).toBeVisible()
  await page.locator('#skipGuide').click()
  await expect(guidePrompt).toBeHidden()

  await page.reload()
  await expect(guidePrompt).toBeHidden()

  await page.locator('#guideBtn').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  const nextBtn = dialog.getByRole('button', { name: '下一步' })
  await nextBtn.click()
  await nextBtn.click()
  await dialog.getByRole('button', { name: '完成' }).click()
  await expect(dialog).toBeHidden()

  const firstSlab = page.locator('#daybars .slab').first()
  await expect(firstSlab).toContainText('单板装备')
  await firstSlab.click()

  const detail = page.locator('#groupDetail')
  await expect(detail).toBeVisible()

  const firstCheckbox = detail.locator('input[type="checkbox"]').first()
  await expect(detail).toContainText('单板雪板')
  await firstCheckbox.check()

  await page.locator('#closeDetail').click()
  await expect(detail).toBeHidden()

  await expect(page.locator('#packedCount')).toHaveText('1')
  await page.reload()
  await expect(page.locator('#packedCount')).toHaveText('1')
})

test('移动端 402 宽色块布局与无横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 })
  await page.goto('./')

  const layout = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth
    const slabs = [...document.querySelectorAll('#daybars .slab')]
    const [first, second] = slabs.map(slab => slab.getBoundingClientRect())
    return { docOverflow, firstLeft: first.left, firstHeight: first.height, gap: second.top - first.bottom }
  })

  expect(layout.docOverflow).toBe(false)
  expect(layout.firstLeft).toBeCloseTo(12, 1)
  expect(layout.firstHeight).toBeCloseTo(226, 1)
  expect(layout.gap).toBeCloseTo(6, 1)
  await page.locator('#skipGuide').click()
  await expect(page.locator('#gearPane .section-title')).not.toBeInViewport()
  await page.locator('.slab.live').click()
  for (const checkbox of await page.locator('#groupDetail input').all()) await checkbox.check()
  await expect(page.locator('.poster strong')).toHaveText('0')
  await page.locator('.up-next').click()
  await expect(page.locator('#modalTitle')).toHaveText('护具与雪镜')
  await page.locator('#closeDetail').click()
  await expect(page.locator('.slab.finished')).toHaveCount(1)
  await expect(page.locator('.slab.live')).toHaveCount(1)
  await expect(page.locator('.slab.live')).toContainText('护具与雪镜')
})
