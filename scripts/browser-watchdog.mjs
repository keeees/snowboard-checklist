// Cleans up browser profiles whose owning process died, including after SIGKILL.
import { spawn, execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync, renameSync, rmSync, lstatSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const self = fileURLToPath(import.meta.url)
const MARKER = '.snowpack-owner.json'
const pause = ms => new Promise(r => setTimeout(r, ms))

export function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' }
}

function writeMarker(dir, data) {
  const tmp = join(dir, MARKER + '.tmp')
  writeFileSync(tmp, JSON.stringify(data))
  renameSync(tmp, join(dir, MARKER))
}

export function listManaged(base = tmpdir()) {
  const out = []
  let names = []
  try { names = readdirSync(base) } catch { return out }
  for (const name of names) {
    if (!name.startsWith('snowpack-browser-') && !name.startsWith('snowpack-e2e-')) continue
    const dir = join(base, name)
    try {
      const st = lstatSync(dir)
      if (!st.isDirectory() || st.isSymbolicLink()) continue
      if (process.getuid && st.uid !== process.getuid()) continue
      const data = JSON.parse(readFileSync(join(dir, MARKER), 'utf8'))
      if (!Number.isInteger(data.owner) || data.owner <= 0) continue
      out.push({ dir, ...data })
    } catch {}
  }
  return out
}

function browserProcesses(dir) {
  const out = execFileSync('ps', ['-axww', '-o', 'pid=,pgid=,stat=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const found = []
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)
    if (!m || m[3].startsWith('Z')) continue
    if (m[4].includes(dir) && !m[4].includes(self)) found.push({ pid: Number(m[1]), pgid: Number(m[2]) })
  }
  return found
}

export async function cleanManaged(entry) {
  const name = basename(entry.dir)
  if (!name.startsWith('snowpack-browser-') && !name.startsWith('snowpack-e2e-')) throw new Error('Not a managed browser directory: ' + entry.dir)
  for (let i = 0; i < 20; i++) {
    const procs = name.startsWith('snowpack-browser-') ? browserProcesses(entry.dir) : []
    for (const p of procs) {
      if (p.pid === p.pgid && p.pgid !== process.pid) {
        try { process.kill(-p.pgid, 'SIGKILL') } catch {}
      }
      try { process.kill(p.pid, 'SIGKILL') } catch {}
    }
    try { rmSync(entry.dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) } catch {}
    await pause(100)
    let exists = false
    try { lstatSync(entry.dir); exists = true } catch {}
    const remaining = name.startsWith('snowpack-browser-') ? browserProcesses(entry.dir) : []
    if (!exists && !remaining.length) return true
  }
  return false
}

function blockedE2e(entry, all) {
  return basename(entry.dir).startsWith('snowpack-e2e-') &&
    all.some(b => b.e2eDir === entry.dir && alive(b.owner))
}

export async function sweepStaleBrowserDirs(base = tmpdir()) {
  const all = listManaged(base)
  const cleaned = []
  const remaining = []
  // Browsers first, then the e2e supervisor directories.
  all.sort((a, b) => Number(basename(a.dir).startsWith('snowpack-e2e-')) - Number(basename(b.dir).startsWith('snowpack-e2e-')))
  for (const entry of all) {
    if (alive(entry.owner) || blockedE2e(entry, listManaged(base))) continue
    const ok = await cleanManaged(entry)
    cleaned.push(entry.dir)
    if (!ok) remaining.push(entry.dir)
  }
  if (remaining.length) throw new Error('Could not remove stale browser directories: ' + JSON.stringify(remaining))
  if (cleaned.length) console.error('Removed stale browser directories: ' + JSON.stringify(cleaned))
  return { cleaned, remaining }
}

let watchdog = null
let watchdogBase = null

async function ensureWatchdog(base) {
  if (watchdog && watchdogBase === base && watchdog.exitCode === null && watchdog.signalCode === null && watchdog.connected) return
  const child = spawn(process.execPath, [self, '--watch', String(process.pid), base], {
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  })
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('Browser cleanup watchdog did not start')), 10000)
    child.once('error', e => { clearTimeout(timer); fail(e) })
    child.once('message', msg => {
      clearTimeout(timer)
      if (msg === 'ready') ok()
      else fail(new Error('Unexpected browser watchdog message'))
    })
    child.once('exit', code => { clearTimeout(timer); fail(new Error('Browser cleanup watchdog exited: ' + code)) })
  })
  child.unref()
  child.channel?.unref()
  watchdog = child
  watchdogBase = base
}

export async function prepareBrowserWatchdog(base = tmpdir()) {
  await ensureWatchdog(base)
}

export function registerManagedDir(dir) {
  const data = { owner: process.pid }
  if (basename(dir).startsWith('snowpack-browser-') && process.env.SNOWPACK_BROWSER_REGISTRY) {
    data.e2eDir = process.env.SNOWPACK_BROWSER_REGISTRY
  }
  writeMarker(dir, data)
}

async function watch(owner, base) {
  let finishing = false
  const finish = async () => {
    if (finishing) return
    finishing = true
    // Only clean after the owner is actually gone.
    if (alive(owner)) { finishing = false; return }
    for (;;) {
      const all = listManaged(base)
      const mine = all.filter(e => e.owner === owner)
      if (!mine.length) process.exit(0)
      mine.sort((a, b) => Number(basename(a.dir).startsWith('snowpack-e2e-')) - Number(basename(b.dir).startsWith('snowpack-e2e-')))
      for (const entry of mine) {
        if (!blockedE2e(entry, listManaged(base))) await cleanManaged(entry)
      }
      if (!listManaged(base).some(e => e.owner === owner)) process.exit(0)
      await pause(300)
    }
  }
  process.on('disconnect', () => { setTimeout(finish, 50); setTimeout(finish, 500) })
  process.on('SIGTERM', () => process.exit(0))
  setInterval(() => {
    if (!alive(owner)) finish()
    else if (!process.connected) process.exit(0)
  }, 250)
  process.send?.('ready')
}

if (process.argv[2] === '--watch' && process.argv[1] && resolve(process.argv[1]) === self) {
  await watch(Number(process.argv[3]), process.argv[4])
}
