import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { flushNetworkMonitor, networkSummary } from '../browser-isolation.mjs'
import { repoRoot, today, startServers, launchBrowser } from './common.mjs'

export async function measureExternalNetwork({ standalone = false } = {}) {
  if (standalone) {
    const servers = await startServers({ proxy: false })
    let browser
    try {
      browser = await launchBrowser()
      const page = await browser.newPage()
      await page.goto(servers.baseURL)
      await page.waitForSelector('#tripTitle')
      await page.waitForTimeout(500)
    } finally {
      if (browser) await browser.close()
      await servers.stop()
    }
  }
  flushNetworkMonitor()
  const metrics = networkSummary()
  const e2ePath = resolve(repoRoot, 'test-results', 'browser-network-e2e.json')
  const e2e = existsSync(e2ePath) ? JSON.parse(readFileSync(e2ePath, 'utf8')) : null
  return {
    metric: 'external_network_requests_from_tests',
    value: metrics.value + (e2e ? e2e.value : 0),
    target: 0,
    sources: { currentMetricsRun: metrics, lastE2eRun: e2e || null },
    note: 'Counts non-localhost browser requests. Requests fulfilled or aborted by an explicit Playwright mock are reported separately and do not reach the network.',
    date: today()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await measureExternalNetwork({ standalone: true }), null, 2))
}
