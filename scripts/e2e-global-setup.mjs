// Runs for both npm run test:e2e and direct playwright test.
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertChromiumArgs } from './browser-isolation.mjs'
import { registrySurvivors, cleanRegistry, readNetworkLog } from './browser-registry.mjs'

export default async function globalSetup(config) {
  for (const project of config.projects) {
    const use = project.use || {}
    const name = use.browserName || 'chromium'
    if (name === 'chromium') assertChromiumArgs(use.launchOptions?.args || [], 'Playwright project ' + project.name)
  }
  if (process.env.SNOWPACK_BROWSER_REGISTRY) return
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
  const dir = mkdtempSync(join(tmpdir(), 'snowpack-e2e-'))
  process.env.SNOWPACK_BROWSER_REGISTRY = dir
  process.env.SNOWPACK_TEST_NETWORK_LOG = join(dir, 'network.jsonl')
  writeFileSync(process.env.SNOWPACK_TEST_NETWORK_LOG, '')
  return async () => {
    const leftovers = registrySurvivors(dir)
    if (leftovers.length) cleanRegistry(dir)
    const summary = readNetworkLog(process.env.SNOWPACK_TEST_NETWORK_LOG)
    mkdirSync(join(root, 'test-results'), { recursive: true })
    writeFileSync(join(root, 'test-results', 'browser-network-e2e.json'), JSON.stringify({ date: new Date().toISOString(), ...summary }, null, 2) + '\n')
    rmSync(dir, { recursive: true, force: true })
    if (leftovers.length) throw new Error('Browser processes or temporary profiles survived: ' + JSON.stringify(leftovers))
    if (summary.value) throw new Error('External network requests from tests: ' + JSON.stringify(summary.external))
  }
}
