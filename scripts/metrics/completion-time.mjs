// Checklist completion time: automated e2e run that packs every listed item by clicking,
// measured from page load until the progress indicator reaches 100%. Reports median over N runs.
import { pathToFileURL } from 'node:url'
import { startServers, launchBrowser, today } from './common.mjs'

export const RUNS = Number(process.env.METRICS_RUNS || 10)

async function timeRun(browser, baseURL) {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  try {
    const start = Date.now()
    await page.goto(baseURL)
    const skip = page.locator('#skipGuide')
    if (await skip.isVisible()) await skip.click()
    // Click by accessible name: checking an item can re-render or move it, so positional indexes are unstable.
    const labels = await page.locator('#checklist input[type=checkbox]').evaluateAll(list => list.filter(b => !b.checked).map(b => b.getAttribute('aria-label')))
    const total = await page.locator('#checklist input[type=checkbox]').count()
    for (const label of labels) {
      const box = page.getByLabel(label, { exact: true })
      if (!(await box.isChecked())) await box.click()
    }
    await page.locator('#progressText').filter({ hasText: '100%' }).waitFor({ timeout: 10000 })
    return { ok: true, ms: Date.now() - start, items: total }
  } catch (error) {
    return { ok: false, error: error.message }
  } finally {
    await context.close()
  }
}

export async function measureCompletionTime() {
  const servers = await startServers({ proxy: false })
  const browser = await launchBrowser()
  const runs = []
  try {
    for (let i = 0; i < RUNS; i++) runs.push(await timeRun(browser, servers.baseURL))
  } finally {
    await browser.close()
    await servers.stop()
  }
  const ok = runs.filter(r => r.ok).map(r => r.ms).sort((a, b) => a - b)
  const pct = p => ok.length ? ok[Math.min(ok.length - 1, Math.floor(p * ok.length))] : null
  return {
    metric: 'checklist_completion_time_ms',
    value: pct(0.5),
    unit: 'ms (median, phone viewport 390x844)',
    runs: runs.length,
    completed: ok.length,
    minMs: ok[0] ?? null,
    p90Ms: pct(0.9),
    maxMs: ok[ok.length - 1] ?? null,
    items: runs.find(r => r.items)?.items ?? null,
    failures: runs.filter(r => !r.ok),
    date: today()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await measureCompletionTime(), null, 2))
}
