// CI pass rate of the Android emulator and iOS simulator jobs on feat/native-app, from gh run list / the jobs API.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { round, today, repoRoot } from './common.mjs'

const REPO = process.env.METRICS_REPO || 'keeees/snowboard-checklist'
const BRANCH = process.env.METRICS_BRANCH || 'feat/native-app'
const N = Number(process.env.METRICS_CI_RUNS || 10)
const JOBS = { android: 'android-emulator', ios: 'ios-simulator' }

function gh(args) {
  return execFileSync('gh', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
}

export async function measureCi() {
  const runs = JSON.parse(gh(['run', 'list', '--repo', REPO, '--branch', BRANCH, '--workflow', 'native-check.yml', '--limit', '100', '--json', 'databaseId,event,headSha,status,conclusion,createdAt']))
  const perJob = { android: [], ios: [] }
  for (const run of runs) {
    if (perJob.android.length >= N && perJob.ios.length >= N) break
    const jobs = JSON.parse(gh(['api', 'repos/' + REPO + '/actions/runs/' + run.databaseId + '/jobs?per_page=100'])).jobs
    for (const [key, name] of Object.entries(JOBS)) {
      const job = jobs.find(j => j.name === name)
      if (!job || job.status !== 'completed' || perJob[key].length >= N) continue
      perJob[key].push({ runId: run.databaseId, event: run.event, sha: run.headSha.slice(0, 7), conclusion: job.conclusion, createdAt: run.createdAt })
    }
  }
  const summarize = list => {
    const passed = list.filter(j => j.conclusion === 'success').length
    return { value: list.length ? round(passed / list.length) : null, counted: list.length, passed, jobs: list }
  }
  return {
    metric: 'ci_pass_rate',
    window: 'last ' + N + ' completed jobs per platform on ' + BRANCH,
    android_emulator: summarize(perJob.android),
    ios_simulator: summarize(perJob.ios),
    date: today()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await measureCi(), null, 2))
}
