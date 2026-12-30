// Runs every metric and prints one machine-readable JSON summary. Usage: npm run metrics
import { measureNorthStar } from './north-star.mjs'
import { measureCompletionTime } from './completion-time.mjs'
import { measureVoice } from './voice.mjs'
import { measurePhoto } from './photo.mjs'
import { measureCi } from './ci-pass-rate.mjs'
import { measureLayoutDefects } from './layout-defects.mjs'
import { today } from './common.mjs'

const out = { date: today(), metrics: {} }
const steps = [
  ['northStar', measureNorthStar],
  ['checklistCompletionTime', measureCompletionTime],
  ['voiceCommandSuccess', measureVoice],
  ['photoRecognition', measurePhoto],
  ['ciPassRate', measureCi],
  ['layoutDefects', measureLayoutDefects]
]
for (const [key, fn] of steps) {
  try {
    out.metrics[key] = await fn()
  } catch (error) {
    out.metrics[key] = { error: error.message }
  }
}
console.log(JSON.stringify(out, null, 2))
