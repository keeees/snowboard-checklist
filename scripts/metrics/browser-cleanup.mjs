// Verifies cleanup after SIGKILL of the browser owner and after a stale-profile sweep.
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sweepStaleBrowserDirs, listManaged } from '../browser-watchdog.mjs'

const self = fileURLToPath(import.meta.url)
const pause = ms => new Promise(r => setTimeout(r, ms))

function processesFor(dir) {
  if (!dir) return []
  const out = execFileSync('ps', ['-axww', '-o', 'pid=,stat=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  return out.split('\n').flatMap(line => {
    const m = line.match(/^\s*(\d+)\s+(\S+)\s+(.*)$/)
    return m && !m[2].startsWith('Z') && m[3].includes(dir) ? [Number(m[1])] : []
  })
}

async function deadPid() {
  const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' })
  await new Promise((ok, fail) => { child.once('error', fail); child.once('exit', ok) })
  return child.pid
}

export async function measureBrowserCleanup() {
  const base = tmpdir()
  const initial = await sweepStaleBrowserDirs(base)
  let holder
  let profile = null
  const stale = mkdtempSync(join(base, 'snowpack-browser-'))
  let live = null
  try {
    holder = spawn(process.execPath, [self, '--holder'], {
      detached: true,
      stdio: ['ignore', 'ignore', 'pipe', 'ipc']
    })
    let stderr = ''
    holder.stderr.on('data', d => { stderr += d })
    profile = await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error('Cleanup probe browser did not start. ' + stderr)), 30000)
      holder.once('error', e => { clearTimeout(timer); fail(e) })
      holder.once('exit', code => { clearTimeout(timer); fail(new Error('Cleanup probe exited before ready (' + code + '). ' + stderr)) })
      holder.once('message', msg => { clearTimeout(timer); ok(msg.profile) })
    })
    holder.removeAllListeners('exit')
    const exited = new Promise(ok => holder.once('exit', ok))
    const killedAt = Date.now()
    holder.kill('SIGKILL')
    await exited

    const deadline = Date.now() + 10000
    while (Date.now() < deadline && (existsSync(profile) || processesFor(profile).length)) await pause(100)
    const watchdog = {
      profiles: existsSync(profile) ? [profile] : [],
      processes: processesFor(profile),
      cleanupMs: Date.now() - killedAt
    }

    // A profile left without a watchdog must be removed by the start/end sweep,
    // while a profile belonging to a live owner must remain untouched.
    writeFileSync(join(stale, '.snowpack-owner.json'), JSON.stringify({ owner: await deadPid() }))
    live = mkdtempSync(join(base, 'snowpack-browser-'))
    writeFileSync(join(live, '.snowpack-owner.json'), JSON.stringify({ owner: process.pid }))
    const swept = await sweepStaleBrowserDirs(base)
    const sweep = {
      removedStaleProfile: !existsSync(stale),
      preservedLiveProfile: existsSync(live),
      remaining: swept.remaining
    }
    const value = watchdog.profiles.length + watchdog.processes.length +
      Number(!sweep.removedStaleProfile) + Number(!sweep.preservedLiveProfile) + sweep.remaining.length
    return {
      metric: 'browser_cleanup_survivors',
      value,
      target: 0,
      scenarios: { sigkillOwner: watchdog, staleSweep: sweep },
      staleProfilesRemovedAtStart: initial.cleaned.length,
      date: new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
    }
  } finally {
    if (holder && holder.exitCode === null && holder.signalCode === null) holder.kill('SIGKILL')
    rmSync(stale, { recursive: true, force: true })
    if (live) rmSync(live, { recursive: true, force: true })
    if (profile && existsSync(profile)) {
      for (const pid of processesFor(profile)) { try { process.kill(pid, 'SIGKILL') } catch {} }
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  if (process.argv.includes('--holder')) {
    delete process.env.SNOWPACK_BROWSER_REGISTRY
    delete process.env.SNOWPACK_TEST_NETWORK_LOG
    const { launchIsolatedBrowser } = await import('../browser-isolation.mjs')
    await launchIsolatedBrowser('chromium')
    const mine = listManaged().find(e => e.owner === process.pid)
    if (!mine) throw new Error('Cleanup probe profile was not registered')
    process.send({ profile: mine.dir })
    setInterval(() => {}, 1000)
  } else {
    try {
      const result = await measureBrowserCleanup()
      console.log(JSON.stringify(result, null, 2))
      if (result.value) process.exitCode = 1
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    }
  }
}
