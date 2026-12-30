// Collect bounded simulator diagnostics when the initial app launch stays blank.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const udid = process.argv[2]
const dir = 'ios-screenshots'
mkdirSync(dir, { recursive: true })
if (udid) {
  const commands = [
    ['launch-processes.txt', ['spawn', udid, 'launchctl', 'list']],
    ['launch-apps.txt', ['listapps', udid]],
    ['launch-system.log', ['spawn', udid, 'log', 'show', '--last', '5m', '--style', 'compact',
      '--predicate', 'process == "App" OR process == "com.apple.WebKit.WebContent" OR process == "com.apple.WebKit.Networking" OR eventMessage CONTAINS "com.snowpack.checklist"']]
  ]
  for (const [name, args] of commands) {
    const r = spawnSync('xcrun', ['simctl', ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 32 * 1024 * 1024 })
    let text = (r.stdout || '') + (r.stderr || '')
    if (name === 'launch-processes.txt') {
      text = text.split('\n').filter(line => /snowpack|WebKit|SpringBoard/i.test(line)).join('\n')
    }
    if (name === 'launch-apps.txt') {
      const i = text.indexOf('com.snowpack.checklist')
      text = i >= 0 ? text.slice(i, i + 3000) : 'com.snowpack.checklist not found'
    }
    if (r.error) text += '\n' + r.error.message + '\n'
    // Keep the most recent part so the artifact stays small.
    text = text.slice(-300000)
    writeFileSync(join(dir, name), text)
    console.error('--- ' + name + ' ---\n' + text.slice(-12000))
  }
}
