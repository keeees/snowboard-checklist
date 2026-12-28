import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('窄屏没有页面溢出，键盘可以进入和退出对话框', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 630 })
  await page.goto('./')
  await expect(page.getByLabel('勾选 单板雪板')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const add = page.getByRole('button', { name: '添加装备', exact: true })
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#item-name')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: '保存' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('#item-name')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(add).toBeFocused()
})

test('清单、分组、引导、行程建议与装备表单通过 axe 的 WCAG A / AA 扫描', async ({ page }) => {
  await page.goto('./')
  await page.getByLabel('勾选 单板雪板').click()
  async function scan(screen) {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    expect(violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]), screen).toEqual([])
  }
  await scan('checklist')
  for (const selector of ['[aria-label="编辑 单板固定器"]', '.slab.live', '#guideBtn']) {
    await page.locator(selector).click()
    await scan(selector)
    await page.keyboard.press('Escape')
  }
  await page.locator('#adviceBtn').click()
  await page.locator('#trip-name').fill('长白山周末双日行程'.repeat(10))
  await page.locator('#modalRoot button[type=submit]').click()
  await scan('advice')
  await page.keyboard.press('Escape')
  await scan('trip progress')
})
