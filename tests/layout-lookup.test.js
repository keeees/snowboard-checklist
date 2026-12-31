import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

let base, repo, head

function file(path, content = 'screenshot') {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  return path
}

function capture(path, sourceSha = head, content = 'screenshot') {
  file(path, content)
  file(path.replace(/\.png$/, '.json'), JSON.stringify({
    sourceSha,
    screenshotSha256: createHash('sha256').update(content).digest('hex')
  }))
  return path
}

function lookup(explicit) {
  const env = { ...process.env }
  delete env.LAYOUT_FIRST_LAUNCH
  if (explicit) env.LAYOUT_FIRST_LAUNCH = explicit
  const url = pathToFileURL(resolve(repo, 'scripts/metrics/layout-defects.mjs')).href
  return spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { newestFirstLaunch } from " + JSON.stringify(url) + ";\n" +
    "try { console.log(newestFirstLaunch()) } catch (e) { console.error(e.message); process.exitCode = 1 }"],
    { cwd: base, env, encoding: 'utf8' })
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'layout-lookup-')))
  repo = join(base, 'nested', 'repo')
  head = 'a'.repeat(40)
  file(join(repo, '.git', 'HEAD'), 'ref: refs/heads/test\n')
  file(join(repo, '.git', 'refs', 'heads', 'test'), head + '\n')
  file(join(repo, 'package.json'), '{"type":"module"}')
  for (const name of ['scripts/metrics/layout-defects.mjs', 'scripts/metrics/common.mjs', 'scripts/ci/png-blank.mjs']) {
    mkdirSync(dirname(join(repo, name)), { recursive: true })
    copyFileSync(resolve(name), join(repo, name))
  }
  file(join(repo, 'scripts/metrics/fixtures/ios-first-launch.png'))
})

afterEach(() => rmSync(base, { recursive: true, force: true }))

const currentPath = () => join(base, 'ski-ci-artifacts', head.slice(0, 7), 'ios', '00-first-launch.png')

describe('layout screenshot lookup', () => {
  it('fails instead of using a fixture, an older artifact, or an unmarked local screenshot', () => {
    file(join(base, 'ski-ci-artifacts', 'bbbbbbb', 'ios', '00-first-launch.png'))
    file(join(repo, 'ios-screenshots', '00-first-launch.png'))
    const result = lookup()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('No default screenshot belongs to current HEAD')
  })

  it('selects the current head screenshot when an older artifact exists', () => {
    const current = capture(currentPath())
    file(join(base, 'ski-ci-artifacts', 'bbbbbbb', 'ios', '00-first-launch.png'))
    const result = lookup()
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(current)
  })

  it('accepts a marked local screenshot and a legacy artifact stored under the current head', () => {
    const local = capture(join(repo, 'ios-screenshots', '00-first-launch.png'))
    expect(lookup().stdout.trim()).toBe(local)
    rmSync(local)
    const legacy = file(join(base, 'ski-ci-artifacts', head, 'ios-screenshots', '00-first-launch.png'))
    expect(lookup().stdout.trim()).toBe(legacy)
  })

  it('rejects mismatched commit metadata and replaced images', () => {
    capture(currentPath(), 'b'.repeat(40))
    expect(lookup().status).toBe(1)
    capture(currentPath())
    writeFileSync(currentPath(), 'different image')
    expect(lookup().status).toBe(1)
  })

  it('reads packed refs and worktree git files', () => {
    const current = capture(currentPath())
    rmSync(join(repo, '.git', 'refs'), { recursive: true })
    file(join(repo, '.git', 'packed-refs'), head + ' refs/heads/test\n')
    expect(lookup().stdout.trim()).toBe(current)

    const gitDir = join(base, 'worktree-git')
    renameSync(join(repo, '.git'), gitDir)
    writeFileSync(join(repo, '.git'), 'gitdir: ' + gitDir + '\n')
    expect(lookup().stdout.trim()).toBe(current)
  })

  it('keeps explicit paths unrestricted by commit and fails when the explicit path is missing', () => {
    file(join(repo, 'old.png'))
    expect(lookup('old.png').stdout.trim()).toBe(join(repo, 'old.png'))
    capture(currentPath())
    const missing = lookup('missing.png')
    expect(missing.status).toBe(1)
    expect(missing.stderr).toContain('missing or unreadable')
  })
})
