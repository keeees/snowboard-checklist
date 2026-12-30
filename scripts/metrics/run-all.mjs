// Runs every metric and prints one machine-readable JSON summary. Usage: npm run metrics
import { measureNorthStar } from './north-star.mjs'
import { measureCompletionTime } from './completion-time.mjs'
import { measureVoice } from './voice.mjs'
import { measurePhoto } from './photo.mjs'
import { measureCi } from './ci-pass-rate.mjs'
import { measureLayoutDefects } from './layout-defects.mjs'
import { today } from './common.mjs'
import { measureExternalNetwork } from './external-network.mjs'
import { assertNoBrowserSurvivors } from '../browser-isolation.mjs'
import { measureBrowserCleanup } from './browser-cleanup.mjs'
import { sweepStaleBrowserDirs } from '../browser-watchdog.mjs'
import { checkBrowserConfiguration } from '../check-browser-args.mjs'

const out = { date: today(), metrics: {} }
const steps = [
  ['northStar', measureNorthStar],
  ['checklistCompletionTime', measureCompletionTime],
  ['voiceCommandSuccess', measureVoice],
  ['photoRecognition', measurePhoto],
  ['ciPassRate', measureCi],
  ['layoutDefects', measureLayoutDefects],
  ['browserCleanup', measureBrowserCleanup]
]

try {
  await sweepStaleBrowserDirs()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
await checkBrowserConfiguration().catch(error => { console.error(error.message); process.exit(1) })
for (const [key, fn] of steps) {
  try {
    out.metrics[key] = await fn()
  } catch (error) {
    out.metrics[key] = { error: error.message }
    if (key === 'layoutDefects' || key === 'browserCleanup') {
      console.error(error.message)
      process.exitCode = 1
    }
  }
}
if (out.metrics.browserCleanup?.value > 0) {
  console.error('Browser cleanup check failed')
  process.exitCode = 1
}
try {
  out.metrics.externalNetworkRequestsFromTests = await measureExternalNetwork()
} catch (error) {
  out.metrics.externalNetworkRequestsFromTests = { error: error.message }
}
try {
  assertNoBrowserSurvivors()
  await sweepStaleBrowserDirs()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
console.log(JSON.stringify(out, null, 2))
