// Registry shared by browser-launching processes and the e2e supervisor.
import { existsSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'

export function writeRegistry(dir, entry) {
  if (!dir) return
  writeFileSync(join(dir, 'browser-' + entry.pid + '.json'), JSON.stringify({ pid: entry.pid, pgid: entry.pgid, tempRoot: entry.tempRoot }))
}

export function removeRegistry(dir, pid) {
  if (dir) rmSync(join(dir, 'browser-' + pid + '.json'), { force: true })
}

function entries(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter(f => /^browser-\d+\.json$/.test(f)).map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')))
}

function ownedProcesses(entry) {
  const out = execFileSync('ps', ['-axww', '-o', 'pid=,pgid=,stat=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const result = []
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)
    if (!m || m[3].startsWith('Z')) continue
    const pid = Number(m[1]), pgid = Number(m[2])
    if (m[4].includes(entry.tempRoot) || (pid === entry.pid && entry.pgid === pgid)) result.push({ pid, pgid })
  }
  return result
}

export function registrySurvivors(dir) {
  const result = []
  for (const entry of entries(dir)) {
    const processes = ownedProcesses(entry).map(p => p.pid)
    const profiles = existsSync(entry.tempRoot) ? [entry.tempRoot] : []
    if (processes.length || profiles.length) result.push({ processes, profiles })
  }
  return result
}

export function cleanRegistry(dir) {
  for (const entry of entries(dir)) {
    const procs = ownedProcesses(entry)
    if (procs.length && entry.pgid && procs.some(p => p.pgid === entry.pgid)) {
      try { process.kill(-entry.pgid, 'SIGKILL') } catch {}
    }
    for (const p of procs) {
      try { process.kill(p.pid, 'SIGKILL') } catch {}
    }
    if (basename(entry.tempRoot).startsWith('snowpack-browser-')) {
      rmSync(entry.tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
    removeRegistry(dir, entry.pid)
  }
}

export function summarizeNetwork(events) {
  const external = events.filter(e => e.kind === 'external').map(e => e.url)
  const mocked = events.filter(e => e.kind === 'mocked').map(e => e.url)
  return { value: external.length, external, mocked: mocked.length, mockedRequests: [...new Set(mocked)] }
}

export function readNetworkLog(path) {
  if (!existsSync(path)) return summarizeNetwork([])
  return summarizeNetwork(readFileSync(path, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)))
}
