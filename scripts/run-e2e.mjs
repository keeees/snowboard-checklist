// Runs Playwright and verifies that no browser or temporary profile remains afterwards.
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, delimiter } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const require = createRequire(import.meta.url)
const registry = await import('./browser-registry.mjs')

const watchdog = await import('./browser-watchdog.mjs')
await watchdog.sweepStaleBrowserDirs()
await watchdog.prepareBrowserWatchdog()
const runDir = mkdtempSync(join(tmpdir(), 'snowpack-e2e-'))
watchdog.registerManagedDir(runDir)
const networkLog = join(runDir, 'network.jsonl')
writeFileSync(networkLog, '')
const cli = require.resolve('@playwright/test/cli')
const child = spawn(process.execPath, [cli, 'test', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, PATH: join(root, 'node_modules', '.bin') + delimiter + (process.env.PATH || ''), SNOWPACK_BROWSER_REGISTRY: runDir, SNOWPACK_TEST_NETWORK_LOG: networkLog }
})

let signalCode = 0
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  process.on(signal, () => {
    signalCode = code
    try { child.kill(signal) } catch {}
    setTimeout(() => {
      try { child.kill('SIGKILL') } catch {}
      registry.cleanRegistry(runDir)
    }, 3000).unref()
  })
}
process.on('exit', () => {
  registry.cleanRegistry(runDir)
})

const exitCode = await new Promise(resolveExit => {
  child.on('error', error => { console.error(error); resolveExit(1) })
  child.on('exit', (code, signal) => resolveExit(code ?? (signal ? 1 : 0)))
})

let failed = false
let leftovers = registry.registrySurvivors(runDir)
if (leftovers.length) {
  // Give worker cleanup a moment to finish.
  await new Promise(r => setTimeout(r, 500))
  leftovers = registry.registrySurvivors(runDir)
}
const staleAfter = watchdog.listManaged().filter(e => e.e2eDir === runDir && !watchdog.alive(e.owner))
for (const entry of staleAfter) {
  if (!leftovers.some(l => l.profiles.includes(entry.dir))) leftovers.push({ processes: [], profiles: [entry.dir] })
}
const hadSurvivors = leftovers.length > 0
if (hadSurvivors) {
  console.error('Browser processes or temporary profiles survived the e2e run: ' + JSON.stringify(leftovers))
  registry.cleanRegistry(runDir)
  leftovers = registry.registrySurvivors(runDir)
  if (leftovers.length) console.error('Cleanup could not remove: ' + JSON.stringify(leftovers))
  failed = true
}

try {
  const summary = registry.readNetworkLog(networkLog)
  mkdirSync(join(root, 'test-results'), { recursive: true })
  writeFileSync(join(root, 'test-results', 'browser-network-e2e.json'), JSON.stringify({ date: new Date().toISOString(), ...summary }, null, 2) + '\n')
  console.error('external_network_requests_from_tests (e2e): ' + summary.value + '; mocked: ' + summary.mocked)
  if (summary.value > 0) {
    console.error('External requests: ' + JSON.stringify(summary.external))
    failed = true
  }
} finally {
  rmSync(runDir, { recursive: true, force: true })
}
try {
  const swept = await watchdog.sweepStaleBrowserDirs()
  if (swept.cleaned.length) failed = true
} catch (error) {
  console.error(error.message)
  failed = true
}
process.exit(signalCode || exitCode || (failed ? 1 : 0))
