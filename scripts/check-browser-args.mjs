// Fails if a browser launcher is missing required Chromium arguments
// or launches a browser without the shared isolation and teardown helper.
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertChromiumArgs, chromiumArgs } from './browser-isolation.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
export async function checkBrowserConfiguration() {
  assertChromiumArgs(chromiumArgs(), 'shared browser launcher')
  const { default: config } = await import('../playwright.config.js')
  let chromiumProjects = 0
  for (const project of config.projects || []) {
    const browser = project.use?.browserName || 'chromium'
    if (browser === 'chromium') {
      chromiumProjects++
      assertChromiumArgs(project.use?.launchOptions?.args || [], 'Playwright project ' + project.name)
    }
  }
  if (!chromiumProjects) throw new Error('No Chromium project found in playwright.config.js')

  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\n').filter(Boolean)
  const problems = []
  for (const file of files) {
    if (!/\.(?:[cm]?js|jsx|ts|tsx|py|sh|rb)$/.test(file)) continue
    if (file === 'scripts/browser-isolation.mjs' || file === 'scripts/check-browser-args.mjs') continue
    if (!existsSync(resolve(root, file))) continue
    const text = readFileSync(resolve(root, file), 'utf8')
    if (/\b(?:chromium|firefox|webkit|puppeteer|browserType)\s*\.\s*(?:launch|launchPersistentContext|launchServer|connectOverCDP)\s*\(/.test(text)) {
      problems.push(file + ': launches a browser directly; use scripts/browser-isolation.mjs')
    }
    if (/^e2e\/.*\.spec\.js$/.test(file) && /from\s+['"]@playwright\/test['"]/.test(text)) {
      problems.push(file + ': imports Playwright tests directly; use e2e/fixtures.js')
    }
  }
  if (problems.length) throw new Error('Browser isolation check failed:\n' + problems.join('\n'))
  return { chromiumProjects }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await checkBrowserConfiguration()
    console.error('Browser launch arguments verified for ' + result.chromiumProjects + ' Chromium project(s)')
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
