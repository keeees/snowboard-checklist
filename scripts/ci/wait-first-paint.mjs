// Captures the iOS simulator until the first-launch screenshot shows real app content.
// Usage: node scripts/ci/wait-first-paint.mjs <udid> <output.png>
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { blankScore } from './png-blank.mjs'

const [udid, out] = process.argv.slice(2)
if (!udid || !out) { console.error('usage: wait-first-paint.mjs <udid> <output.png>'); process.exit(2) }
mkdirSync(dirname(out), { recursive: true })
const tmp = out.replace(/\.png$/, '.attempt.png')
const deadline = Date.now() + 60000
const started = Date.now()
let attempts = 0
let last = null
while (Date.now() < deadline) {
  attempts++
  execFileSync('xcrun', ['simctl', 'io', udid, 'screenshot', tmp], { stdio: 'ignore' })
  last = blankScore(tmp)
  console.log(`attempt ${attempts} after ${Date.now() - started}ms: ${JSON.stringify(last)}`)
  if (!last.blank) {
    copyFileSync(tmp, out)
    writeFileSync(out.replace(/\.png$/, '.json'), JSON.stringify({ attempts, waitedMs: Date.now() - started, ...last }, null, 2) + '\n')
    rmSync(tmp, { force: true }); console.log('first paint captured')
    process.exit(0)
  }
  await new Promise(r => setTimeout(r, 1500))
}
copyFileSync(tmp, out)
writeFileSync(out.replace(/\.png$/, '.json'), JSON.stringify({ attempts, waitedMs: Date.now() - started, ...last }, null, 2) + '\n')
rmSync(tmp, { force: true }); console.error('first-launch screenshot stayed blank for 60s')
process.exit(1)
