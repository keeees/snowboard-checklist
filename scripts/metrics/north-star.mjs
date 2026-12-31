// North star: share of scripted runs in which a user packs a full checklist from start to finish.
// Each run: fresh browser context -> open the app -> skip the first-run guide -> check every listed item
// -> progress shows 100% -> reload -> every item is still checked.
import { pathToFileURL } from 'node:url'
import { startServers, launchBrowser, round, today } from './common.mjs'

export const RUNS = Number(process.env.METRICS_RUNS || 10)

async function packFullChecklist(browser, baseURL) {
  const context = await browser.newContext({ locale: 'zh-CN' })
  const page = await context.newPage()
  const started = Date.now()
  try {
    await page.goto(baseURL)
    const skip = page.locator('#skipGuide')
    if (await skip.isVisible()) await skip.click()
    const boxes = page.locator('#checklist input[type=checkbox]')
    const total = await boxes.count()
    if (total === 0) throw new Error('no checklist items rendered')
    for (let i = 0; i < total; i++) {
      const box = boxes.nth(i)
      if (!(await box.isChecked())) await box.check()
    }
    const progress = (await page.locator('#progressText').textContent())?.trim()
    const packed = Number((await page.locator('#packedCount').textContent())?.trim())
    await page.reload()
    const after = page.locator('#checklist input[type=checkbox]')
    const afterTotal = await after.count()
    let stillChecked = 0
    for (let i = 0; i < afterTotal; i++) if (await after.nth(i).isChecked()) stillChecked++
    const progressAfter = (await page.locator('#progressText').textContent())?.trim()
    const ok = progress === '100%' && packed === total && afterTotal === total && stillChecked === total && progressAfter === '100%'
    return { ok, total, packed, progress, stillChecked, progressAfter, ms: Date.now() - started }
  } catch (error) {
    return { ok: false, error: error.message, ms: Date.now() - started }
  } finally {
    await context.close()
  }
}

export async function measureNorthStar() {
  const servers = await startServers({ proxy: false })
  const browser = await launchBrowser()
  const runs = []
  try {
    for (let i = 0; i < RUNS; i++) runs.push(await packFullChecklist(browser, servers.baseURL))
  } finally {
    await browser.close()
    await servers.stop()
  }
  const passed = runs.filter(r => r.ok).length
  const times = runs.map(r => r.ms).sort((a, b) => a - b)
  return {
    metric: 'north_star_full_checklist_completion_rate',
    value: round(passed / runs.length),
    unit: 'share of runs',
    runs: runs.length,
    passed,
    itemsPerChecklist: runs.find(r => r.total)?.total ?? null,
    medianRunMs: times[Math.floor(times.length / 2)],
    failures: runs.filter(r => !r.ok),
    date: today()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await measureNorthStar(), null, 2))
}
