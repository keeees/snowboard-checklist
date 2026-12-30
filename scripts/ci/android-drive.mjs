// Android emulator driver: finds the app's debug WebView over adb and runs the shared checklist path.
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { CDP, fetchJson, run, sleep } from './webview-cdp.mjs'
import { driveChecklistPath } from './checklist-path.mjs'

const PKG = 'com.snowpack.checklist'
const ACTIVITY = PKG + '/.MainActivity'
const OUT = process.env.SCREENSHOT_DIR || 'android-screenshots'
const PORT = 9222
mkdirSync(OUT, { recursive: true })

const adb = (...args) => run('adb', args)
function screenshot(name) {
  const png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 })
  writeFileSync(OUT + '/' + name + '.png', png)
  console.log('screenshot ' + name + '.png (' + png.length + ' bytes)')
}

async function launch() {
  try { adb('shell', 'am', 'force-stop', PKG) } catch {}
  console.log(adb('shell', 'am', 'start', '-W', '-n', ACTIVITY).trim())
  await sleep(3000)
}

async function relaunch() {
  // Android WebView writes localStorage to disk asynchronously. Background the app,
  // as a user does when leaving it, and give the last write time to reach disk.
  adb('shell', 'input', 'keyevent', '3')
  await sleep(6000)
  await launch()
}

async function connect() {
  const deadline = Date.now() + 90000
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      const pid = adb('shell', 'pidof', PKG).trim().split(/\s+/)[0]
      if (!pid) throw new Error('app process not running')
      const sockets = adb('shell', 'cat', '/proc/net/unix')
      const names = [...sockets.matchAll(/@(webview_devtools_remote_\d+)/g)].map(match => match[1])
      const candidates = ['webview_devtools_remote_' + pid, ...names.filter(name => name !== 'webview_devtools_remote_' + pid)]
      for (const socket of candidates) {
        try { adb('forward', '--remove', 'tcp:' + PORT) } catch {}
        adb('forward', 'tcp:' + PORT, 'localabstract:' + socket)
        try {
          const pages = await fetchJson('http://127.0.0.1:' + PORT + '/json')
          const page = pages.find(p => p.webSocketDebuggerUrl && /localhost/.test(p.url || '')) || pages.find(p => p.webSocketDebuggerUrl && p.type === 'page')
          if (page) {
            console.log('Connected to WebView via ' + socket + ': ' + page.url)
            return await CDP.connect(page.webSocketDebuggerUrl)
          }
          lastError = 'no page in ' + JSON.stringify(pages)
        } catch (error) {
          lastError = socket + ': ' + error.message
        }
      }
      if (!candidates.length) lastError = 'no webview devtools socket yet'
    } catch (error) {
      lastError = error.message
    }
    await sleep(1500)
  }
  throw new Error('Could not connect to Android WebView devtools: ' + lastError)
}

try {
  adb('shell', 'input', 'keyevent', '82')
  await launch()
  await driveChecklistPath({ connect, relaunch, screenshot, outDir: OUT })
  console.log('Android checklist path passed')
} catch (error) {
  console.error('Android checklist path FAILED: ' + (error.stack || error.message))
  try { screenshot('99-failure') } catch {}
  try { writeFileSync(OUT + '/logcat.txt', adb('logcat', '-d')) } catch {}
  process.exit(1)
}
