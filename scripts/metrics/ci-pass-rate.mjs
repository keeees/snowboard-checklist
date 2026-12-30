// CI pass rate of the Android emulator and iOS simulator jobs on feat/native-app.
// Window: every completed job from runs whose head commit is CI_FINAL_SHA (the commit where both
// jobs reached their final form) or a descendant of it. Earlier setup failures are excluded.
// Each run attempt counts separately, so reruns are included. Cancelled jobs (for example a macOS
// runner that was never acquired) are excluded because they say nothing about the job itself.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { round, today, repoRoot } from './common.mjs'

const REPO = process.env.METRICS_REPO || 'keeees/snowboard-checklist'
const BRANCH = process.env.METRICS_BRANCH || 'feat/native-app'
function finalJobsCommit() {
  const workflow = readFileSync(resolve(repoRoot, '.github/workflows/native-check.yml'), 'utf8')
  const marker = workflow.split('\n').find(line => line.trim().startsWith('NATIVE_CI_METRICS_WINDOW:'))
  if (!marker) throw new Error('NATIVE_CI_METRICS_WINDOW marker missing from workflow')
  const commits = execFileSync('git', ['log', '--first-parent', '--reverse', '--format=%H', '-S', marker.trim(), 'HEAD', '--', '.github/workflows/native-check.yml'], { cwd: repoRoot, encoding: 'utf8' }).trim().split('\n').filter(Boolean)
  if (!commits.length) throw new Error('Commit introducing ' + marker.trim() + ' not found')
  return commits[commits.length - 1]
}
export const CI_FINAL_SHA = process.env.METRICS_CI_SINCE || finalJobsCommit()
const JOBS = { android: 'android-emulator', ios: 'ios-simulator' }

function gh(args) {
  return execFileSync('gh', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
}

function inLineage(sha, cache) {
  if (cache.has(sha)) return cache.get(sha)
  let ok = false
  if (sha === CI_FINAL_SHA) ok = true
  else {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', CI_FINAL_SHA, sha], { cwd: repoRoot, stdio: 'ignore' })
      ok = true
    } catch {
      try {
        execFileSync('git', ['fetch', '--quiet', 'origin', sha], { cwd: repoRoot, stdio: 'ignore' })
        execFileSync('git', ['merge-base', '--is-ancestor', CI_FINAL_SHA, sha], { cwd: repoRoot, stdio: 'ignore' })
        ok = true
      } catch { ok = false }
    }
  }
  cache.set(sha, ok)
  return ok
}

export async function measureCi() {
  const runs = JSON.parse(gh(['run', 'list', '--repo', REPO, '--branch', BRANCH, '--workflow', 'native-check.yml', '--limit', '100', '--json', 'databaseId,event,headSha,status,conclusion,createdAt,attempt']))
  const cache = new Map()
  const perJob = { android: [], ios: [] }
  const includedRuns = []
  for (const run of runs) {
    if (!inLineage(run.headSha, cache)) continue
    includedRuns.push(run.databaseId)
    const attempts = Math.max(1, Number(run.attempt) || 1)
    for (let attempt = 1; attempt <= attempts; attempt++) {
      let jobs
      try {
        jobs = JSON.parse(gh(['api', `repos/${REPO}/actions/runs/${run.databaseId}/attempts/${attempt}/jobs?per_page=100`])).jobs
      } catch { continue }
      for (const [key, name] of Object.entries(JOBS)) {
        const job = jobs.find(j => j.name === name)
        if (!job || job.status !== 'completed') continue
        if (job.conclusion === 'skipped' || job.conclusion === 'cancelled') continue
        perJob[key].push({ runId: run.databaseId, attempt, event: run.event, sha: run.headSha.slice(0, 7), conclusion: job.conclusion, createdAt: run.createdAt })
      }
    }
  }
  const summarize = list => {
    const passed = list.filter(j => j.conclusion === 'success').length
    return { value: list.length ? round(passed / list.length) : null, counted: list.length, passed, jobs: list }
  }
  return {
    metric: 'ci_pass_rate',
    window: 'completed jobs from runs on ' + BRANCH + ' whose head commit is ' + CI_FINAL_SHA.slice(0, 7) + ' (jobs in their final form) or a descendant; every run attempt counted, cancelled jobs (runner not acquired) excluded',
    sinceSha: CI_FINAL_SHA,
    runs: includedRuns,
    android_emulator: summarize(perJob.android),
    ios_simulator: summarize(perJob.ios),
    date: today()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await measureCi(), null, 2))
}
