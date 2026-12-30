import { writeRegistry, removeRegistry } from './browser-registry.mjs'
import { prepareBrowserWatchdog, registerManagedDir, sweepStaleBrowserDirs } from './browser-watchdog.mjs'
// Isolated browser launches for local tests and metrics.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, appendFileSync, rmSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

export const REQUIRED_CHROMIUM_ARGS = Object.freeze([
  '--disable-features=OptimizationHints,OptimizationGuideModelDownloading,OptimizationHintsFetching,OptimizationTargetPrediction,OnDeviceModel',
  '--no-proxy-server',
  '--disable-background-networking',
  '--disable-component-update',
  '--no-first-run'
])

const features = arg => arg.startsWith('--disable-features=') ? arg.slice('--disable-features='.length).split(',') : []

export function missingChromiumArgs(args = []) {
  // Chromium honors only the last occurrence of a repeated switch.
  const last = [...args].reverse().find(a => a.startsWith('--disable-features=')) || ''
  const disabled = new Set(features(last))
  const missing = []
  for (const required of REQUIRED_CHROMIUM_ARGS) {
    if (required.startsWith('--disable-features=')) {
      const absent = features(required).filter(f => !disabled.has(f))
      if (absent.length) missing.push('--disable-features=' + absent.join(','))
    } else if (!args.includes(required)) {
      missing.push(required)
    }
  }
  return missing
}

export function assertChromiumArgs(args, where = 'browser') {
  const missing = missingChromiumArgs(args)
  if (missing.length) throw new Error(where + ' is missing required browser launch args: ' + missing.join(' '))
}

// Preserve Playwright's default disabled features alongside the required ones.
export function chromiumArgs() {
  let defaults = []
  try {
    const require = createRequire(import.meta.url)
    const text = readFileSync(require.resolve('playwright-core/lib/coreBundle.js'), 'utf8')
    const start = text.indexOf('disabledFeatures = [')
    const end = text.indexOf('].filter(Boolean)', start)
    if (start >= 0 && end > start) defaults = [...text.slice(start, end).matchAll(/^\s*"([A-Za-z0-9_]+)",?\s*$/gm)].map(m => m[1])
  } catch {}
  const all = [...new Set([...defaults, ...features(REQUIRED_CHROMIUM_ARGS[0])])]
  const args = ['--disable-features=' + all.join(','), ...REQUIRED_CHROMIUM_ARGS.slice(1)]
  assertChromiumArgs(args)
  return args
}

export function isExternalRequest(url) {
  let u
  try { u = new URL(url) } catch { return false }
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return false
  const host = u.hostname.toLowerCase()
  return !(host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '[::1]')
}

const requests = { external: [], mocked: [] }

function record(kind, source, url) {
  requests[kind].push(url)
  const log = process.env.SNOWPACK_TEST_NETWORK_LOG
  if (log) {
    try { appendFileSync(log, JSON.stringify({ kind, source, url }) + '\n') } catch {}
  }
}

export function networkSummary() {
  return {
    value: requests.external.length,
    external: [...requests.external],
    mocked: requests.mocked.length,
    mockedRequests: [...new Set(requests.mocked)]
  }
}

export function recordExternalUrl(source, url, mocked = false) {
  if (isExternalRequest(url)) record(mocked ? 'mocked' : 'external', source, url)
}

const instrumented = new WeakSet()
const flushers = new Set()

export function monitorContext(context) {
  if (instrumented.has(context)) return context
  instrumented.add(context)
  const mocked = new WeakSet()
  const pending = new Set()
  const wrappedPages = new WeakSet()

  const wrapRoute = target => {
    if (wrappedPages.has(target)) return
    wrappedPages.add(target)
    const original = target.route.bind(target)
    target.route = async (pattern, handler, options) => original(pattern, async (route, request) => {
      const fulfill = route.fulfill.bind(route)
      const abort = route.abort.bind(route)
      route.fulfill = async (...args) => { mocked.add(request); return await fulfill(...args) }
      route.abort = async (...args) => { mocked.add(request); return await abort(...args) }
      return await handler(route, request)
    }, options)
  }
  wrapRoute(context)
  for (const p of context.pages()) wrapRoute(p)
  context.on('page', p => {
    wrapRoute(p)
    p.on('websocket', ws => recordExternalUrl('browser', ws.url()))
  })

  const finish = request => {
    if (!pending.delete(request)) return
    recordExternalUrl('browser', request.url(), mocked.has(request))
  }
  context.on('request', request => {
    if (isExternalRequest(request.url())) pending.add(request)
  })
  context.on('requestfinished', finish)
  context.on('requestfailed', finish)
  const flush = () => { for (const request of [...pending]) finish(request) }
  flushers.add(flush)
  context.on('close', () => { flush(); flushers.delete(flush) })
  return context
}

export function flushNetworkMonitor() {
  for (const flush of flushers) flush()
}

function listProcesses() {
  const out = execFileSync('ps', ['-axww', '-o', 'pid=,ppid=,pgid=,stat=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  return out.split('\n').map(line => {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)
    return m ? { pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), stat: m[4], command: m[5] } : null
  }).filter(Boolean)
}

const active = new Set()
const history = new Set()

function survivors(entry) {
  const processes = listProcesses().filter(p => !p.stat.startsWith('Z') && (
    (entry.pgid && p.pgid === entry.pgid) ||
    (p.pid === entry.pid && !entry.exited()) ||
    p.command.includes(entry.tempRoot)
  )).map(p => p.pid)
  return { processes, profiles: existsSync(entry.tempRoot) ? [entry.tempRoot] : [] }
}

function killGroup(entry) {
  if (entry.pgid) {
    try { process.kill(-entry.pgid, 'SIGKILL') } catch {}
  }
  try {
    for (const pid of survivors(entry).processes) {
      try { process.kill(pid, 'SIGKILL') } catch {}
    }
  } catch {}
}

function removeTemp(entry) {
  try { rmSync(entry.tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
}

function cleanupAll() {
  for (const entry of active) {
    killGroup(entry)
    removeTemp(entry)
    active.delete(entry)
    removeRegistry(process.env.SNOWPACK_BROWSER_REGISTRY, entry.pid)
  }
}

let installed = false
function installHandlers() {
  if (installed) return
  installed = true
  process.on('exit', cleanupAll)
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.on(signal, () => {
      cleanupAll()
      process.exit(code)
    })
  }
  process.on('uncaughtExceptionMonitor', cleanupAll)
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

export function assertNoBrowserSurvivors() {
  const problems = []
  for (const entry of history) {
    const s = survivors(entry)
    if (s.processes.length || s.profiles.length) problems.push(s)
  }
  for (const entry of active) problems.push(survivors(entry))
  if (problems.length) throw new Error('Browser processes or temporary profiles survived: ' + JSON.stringify(problems))
}

let queue = Promise.resolve()
function serialize(fn) {
  const result = queue.then(fn, fn)
  queue = result.catch(() => {})
  return result
}

export async function launchIsolatedBrowser(browserName = 'chromium', options = {}) {
  const pw = await import('playwright')
  const type = pw[browserName]
  if (!type) throw new Error('Unknown browser: ' + browserName)
  installHandlers()

  const { server, tempRoot } = await serialize(async () => {
    const base = tmpdir()
    await sweepStaleBrowserDirs(base)
    await prepareBrowserWatchdog(base)
    const tempRoot = mkdtempSync(join(tmpdir(), 'snowpack-browser-'))
    try { registerManagedDir(tempRoot) } catch (error) { rmSync(tempRoot, { recursive: true, force: true }); throw error }
    const previous = process.env.TMPDIR
    process.env.TMPDIR = tempRoot
    try {
      // Linux WebKit rejects Chromium-only command-line switches.
    const chromiumOnly = new Set(['--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--no-first-run'])
    const args = browserName === 'chromium'
      ? [...chromiumArgs(), ...(options.args || [])]
      : (options.args || []).filter(a => !a.startsWith('--disable-features=') && !chromiumOnly.has(a))
      if (browserName === 'chromium') assertChromiumArgs(args)
      const server = await type.launchServer({
        ...options, args, host: '127.0.0.1',
        handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false
      })
      return { server, tempRoot }
    } catch (error) {
      rmSync(tempRoot, { recursive: true, force: true })
      throw error
    } finally {
      if (previous === undefined) delete process.env.TMPDIR
      else process.env.TMPDIR = previous
    }
  })

  const child = server.process()
  const entry = {
    pid: child.pid, pgid: null, tempRoot,
    exited: () => child.exitCode !== null || child.signalCode !== null
  }
  const procs = listProcesses()
  const own = procs.find(p => p.pid === process.pid)
  const main = procs.find(p => p.pid === child.pid)
  if (main && own && main.pgid === main.pid && main.pgid !== own.pgid) entry.pgid = main.pgid
  active.add(entry)
  writeRegistry(process.env.SNOWPACK_BROWSER_REGISTRY, entry)

  // Once the group has exited, do not signal a recycled process group later.
  const force = () => {
    if (entry.pgid) {
      const members = listProcesses().filter(p => p.pgid === entry.pgid)
      const owned = members.some(p => p.pid === entry.pid ? !entry.exited() : p.command.includes(tempRoot)) ||
        (members.length > 0 && !entry.exited())
      if (!owned && members.length === 0) entry.pgid = null
    }
    killGroup(entry)
    removeTemp(entry)
  }

  let browser
  try {
    if (browserName === 'chromium') assertChromiumArgs(child.spawnargs || [], 'launched Chromium')
    browser = await type.connect(server.wsEndpoint())
  } catch (error) {
    await server.kill().catch(() => {})
    force()
    active.delete(entry)
    removeRegistry(process.env.SNOWPACK_BROWSER_REGISTRY, entry.pid)
    throw error
  }

  const originalNewContext = browser.newContext.bind(browser)
  browser.newContext = async (...args) => monitorContext(await originalNewContext(...args))
  browser.newPage = async (...args) => {
    const context = await browser.newContext(args[0])
    return await context.newPage()
  }

  let closing = null
  browser.close = () => {
    if (!closing) {
      closing = (async () => {
        flushNetworkMonitor()
        try { await Promise.race([server.close(), sleep(5000)]) } catch {}
        for (let i = 0; i < 10; i++) {
          if (!survivors(entry).processes.length) break
          await sleep(100)
        }
        force()
        for (let i = 0; i < 20; i++) {
          const s = survivors(entry)
          if (!s.processes.length && !s.profiles.length) break
          await sleep(100)
        }
        const s = survivors(entry)
        active.delete(entry)
        history.add(entry)
        if (!s.processes.length && !s.profiles.length) {
          entry.pgid = null
          removeRegistry(process.env.SNOWPACK_BROWSER_REGISTRY, entry.pid)
        }
        if (s.processes.length || s.profiles.length) {
          process.exitCode = 1
          throw new Error('Browser processes or temporary profiles survived: ' + JSON.stringify(s))
        }
      })()
    }
    return closing
  }
  return browser
}
