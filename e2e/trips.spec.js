import { test, expect } from './fixtures.js'
import fs from 'node:fs/promises'

async function checkNoHorizontalOverflow(page) {
  const noOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  )
  expect(noOverflow).toBe(true)
}

async function saveModal(page) {
  await page.locator('#modalRoot button[type="submit"]').click()
}

async function clickListMenuItem(page, id) {
  await page.locator('#listMenu summary').click()
  await page.locator(`#${id}`).click()
}

test('模板、固定器设置与独立行程在归档、下载和恢复后保持一致', async ({ page }, testInfo) => {
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`)
  })

  await page.goto('./')
  await checkNoHorizontalOverflow(page)
  await expect(page.getByTestId('packed-count')).toHaveText('0')

  await expect(page.getByLabel('勾选 单板雪板')).toBeVisible()
  const initialItemCount = await page.locator('.item').count()
  expect(initialItemCount).toBeGreaterThan(0)

  await page.getByRole('button', { name: '野雪滑行', exact: true }).click()
  await expect(page.locator('#safetyNotice')).toBeVisible()
  await expect(page.getByLabel('勾选 雪崩信标')).toBeVisible()

  await page.getByRole('button', { name: '室内练习', exact: true }).click()
  await expect(page.locator('.tag').first()).toBeVisible()

  await page.getByRole('button', { name: '出国滑雪', exact: true }).click()
  await expect(page.getByLabel('勾选 护照与入境材料')).toBeVisible()

  await page.getByRole('button', { name: '雪场当天随身', exact: true }).click()
  await expect(page.locator('#backcountryToggle')).toBeHidden()

  await page.getByRole('button', { name: '多日道内滑雪', exact: true }).click()

  await page.locator('#editSetupBtn').click()
  await page.locator('#stance').selectOption('goofy')
  await page.locator('#frontAngle').fill('18')
  await page.locator('#rearAngle').fill('-6')
  await page.locator('#stanceWidth').fill('54.5')
  await saveModal(page)
  await expect(page.locator('#setupSummary')).toContainText('54.5 cm')

  await page.locator('#backcountryInput').click()
  const withBackcountryCount = await page.locator('.item').count()
  expect(withBackcountryCount).toBeGreaterThan(initialItemCount)
  await page.locator('#backcountryInput').click()
  await expect(page.locator('.item')).toHaveCount(initialItemCount)

  await page.getByRole('button', { name: '在单板装备中添加装备', exact: true }).click()
  await expect(page.locator('#item-category')).toHaveValue('单板装备')
  await page.locator('#item-name').fill('备用绑带')
  await saveModal(page)
  await expect(page.locator('.item')).toHaveCount(initialItemCount + 1)

  await page.getByLabel('勾选 单板雪板').click()
  await page.getByRole('button', { name: '已带', exact: true }).click()
  await page.locator('#searchInput').fill('雪板')

  await page.locator('#addTripBtn').click()
  await page.locator('#trip-name').fill('崇礼周末')
  await page.locator('#trip-description').fill('出发前复核板包和固定器')
  await saveModal(page)

  await expect(page.getByTestId('packed-count')).toHaveText('0')
  await expect(page.locator('#searchInput')).toHaveValue('')
  await expect(page.locator('#setupSummary')).toContainText('-6°')

  await page.getByLabel('勾选 单板雪板').click()
  await page.reload()
  await expect(page.locator('#tripTitle')).toHaveText('崇礼周末')
  await expect(page.getByTestId('packed-count')).toHaveText('1')
  await expect(page.locator('#setupSummary')).toContainText('右脚在前')
  await checkNoHorizontalOverflow(page)

  await clickListMenuItem(page, 'saveTemplateBtn')
  await page.locator('#template-name').fill('常用套装')
  await saveModal(page)
  await expect(page.getByTestId('packed-count')).toHaveText('0')

  await page.locator('#addTripBtn').click()
  await expect(page.locator('#trip-template option:checked')).toContainText('常用套装')
  await page.locator('#trip-name').fill('第二次出发')
  await saveModal(page)
  await expect(page.getByTestId('packed-count')).toHaveText('0')

  await page.getByLabel('勾选 备用绑带').click()
  await clickListMenuItem(page, 'cloneTripBtn')
  await expect(page.getByTestId('packed-count')).toHaveText('1')
  await expect(page.locator('#tripTitle')).toHaveText('第二次出发（副本）')

  await clickListMenuItem(page, 'renameTripBtn')
  await page.locator('#trip-name').fill('第三次出发')
  await saveModal(page)

  await clickListMenuItem(page, 'archiveTripBtn')
  await expect(page.getByText('已归档', { exact: true }).first()).toBeVisible()

  await page.getByRole('button', { name: /^第三次出发 1[/]23$/ }).click()
  await expect(page.locator('#listKind')).toHaveText('已归档')

  await clickListMenuItem(page, 'archiveTripBtn')
  await expect(page.locator('#listKind')).toHaveText('我的行程')
  await expect(page.getByLabel('勾选 备用绑带')).toBeChecked()

  await page.getByRole('button', { name: /^崇礼周末 1[/]23$/ }).click()
  await expect(page.getByLabel('勾选 备用绑带')).not.toBeChecked()

  await page.locator('#backupMenu summary').click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#exportBtn').click(),
  ])
  const backupPath = testInfo.outputPath('snowpack-backup.json')
  await download.saveAs(backupPath)

  const backupData = JSON.parse(await fs.readFile(backupPath, 'utf-8'))
  expect(Array.isArray(backupData.trips)).toBe(true)
  const chongliTrip = backupData.trips.find((t) => t.name === '崇礼周末')
  expect(chongliTrip).toBeTruthy()
  expect(chongliTrip.setup.rearAngle).toBe(-6)

  page.once('dialog', (dialog) => dialog.accept())
  await clickListMenuItem(page, 'deleteTripBtn')
  await expect(page.getByRole('button', { name: /^崇礼周末/ })).toHaveCount(0)

  await page.locator('#backupMenu summary').click()
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#importBtn').click(),
  ])
  page.once('dialog', (dialog) => dialog.accept())
  await fileChooser.setFiles(backupPath)

  await expect(page.locator('#toast')).toContainText('备份导入成功')
  await page.reload()
  await expect(page.locator('#tripTitle')).toHaveText('崇礼周末')
  await expect(page.getByTestId('packed-count')).toHaveText('1')
  await expect(page.locator('#setupSummary')).toContainText('54.5 cm')
  await checkNoHorizontalOverflow(page)

  expect(errors).toEqual([])
})

test('打开行程表单后的初始聚焦不会打断用户输入', async ({ page }) => {
  await page.goto('./')
  await page.locator('#addTripBtn').evaluate(button => {
    button.addEventListener('click', () => {
      const original = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = callback => {
        window.requestAnimationFrame = original
        window.releaseModalFocus = callback
        return 0
      }
    }, { capture: true, once: true })
  })
  await page.locator('#addTripBtn').click()
  await page.locator('#trip-name').fill('崇礼周末')
  await page.locator('#trip-description').focus()
  await page.evaluate(() => {
    window.releaseModalFocus(performance.now())
  })
  await expect(page.locator('#trip-description')).toBeFocused()
  await page.keyboard.insertText('出发前复核板包和固定器')
  await saveModal(page)
  await expect(page.locator('#tripTitle')).toHaveText('崇礼周末')
  await expect(page.locator('#tripDescription')).toHaveText('出发前复核板包和固定器')
})
