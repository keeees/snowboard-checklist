// Wait for the freshly booted simulator to render its home screen before launching the app.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blankScore } from './png-blank.mjs'

const udid = process.argv[2]
if (!udid) { console.error('usage: wait-simulator-ready.mjs <udid>'); process.exit(2) }
const dir = mkdtempSync(join(tmpdir(), 'snowpack-simulator-'))
const path = join(dir, 'home.png')
const deadline = Date.now() + 120000
let ready = false
try {
  while (Date.now() < deadline) {
    try {
      execFileSync('xcrun', ['simctl', 'io', udid, 'screenshot', path], { stdio: 'ignore', timeout: 30000 })
      if (existsSync(path) && !blankScore(path).blank) { ready = true; break }
    } catch (error) {
      console.error('Simulator screenshot not ready: ' + error.message)
    }
    await new Promise(r => setTimeout(r, 1500))
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
if (!ready) {
  console.error('iOS simulator did not render its home screen within 120 seconds')
  process.exitCode = 1
} else {
  console.log('iOS simulator home screen is rendering')
}
