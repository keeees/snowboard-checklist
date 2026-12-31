// Voice command -> item checked success rate, using the mock provider (AI_PROVIDER=mock) over a fixed corpus.
// The command text is entered in the assistant's text box, which is the same path a voice transcript takes.
// A case succeeds when, after pressing 确认, exactly the expected items are checked (or the expected
// non-check behaviour happens) and the state survives a reload.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { startServers, launchBrowser, round, today, repoRoot } from './common.mjs'

export async function measureVoice() {
  const corpus = JSON.parse(readFileSync(repoRoot + '/scripts/metrics/corpus/voice-commands.json', 'utf8'))
  const servers = await startServers({ proxy: true })
  const browser = await launchBrowser()
  const results = []
  try {
    for (const c of corpus.cases) {
      const context = await browser.newContext({ locale: 'zh-CN' })
      const page = await context.newPage()
      await page.addInitScript(url => localStorage.setItem('snowboard-checklist:assistant-proxy', url), servers.proxyURL)
      const result = { id: c.id, command: c.say, expect: c.expect }
      try {
        await page.goto(servers.baseURL + (corpus.preset ? '?preset=' + corpus.preset : ''))
        const skip = page.locator('#skipGuide')
        if (await skip.isVisible()) await skip.click()
        for (const name of c.preChecked || []) await page.getByLabel('勾选 ' + name, { exact: true }).check()
        await page.locator('#assistantOpen').click()
        await page.locator('#assistantText').fill(c.say)
        await page.locator('#assistantForm button[type=submit]').click()
        const status = page.locator('#assistantStatus')
        await page.waitForTimeout(300)
        if (c.expect === 'check' || c.expect === 'uncheck') {
          const confirm = page.getByRole('button', { name: '确认', exact: true })
          await confirm.waitFor({ timeout: 8000 })
          result.status = (await status.textContent())?.trim()
          await confirm.click()
          await page.waitForTimeout(200)
          await page.reload()
          const wrong = []
          for (const name of c.items) {
            const checked = await page.getByLabel('勾选 ' + name, { exact: true }).isChecked()
            const want = c.expect === 'check'
            if (checked !== want) wrong.push(name)
          }
          result.ok = wrong.length === 0
          if (wrong.length) result.wrong = wrong
        } else if (c.expect === 'no-change') {
          await page.waitForTimeout(700)
          result.status = (await status.textContent())?.trim()
          const confirmVisible = await page.getByRole('button', { name: '确认', exact: true }).isVisible().catch(() => false)
          const checkedCount = await page.locator('#checklist input[type=checkbox]:checked').count()
          result.ok = !confirmVisible && checkedCount === (c.preChecked || []).length
          result.confirmOffered = confirmVisible
        } else {
          throw new Error('unknown expectation ' + c.expect)
        }
      } catch (error) {
        result.ok = false
        result.error = error.message.split('\n')[0]
      }
      results.push(result)
      await context.close()
    }
  } finally {
    await browser.close()
    await servers.stop()
  }
  const passed = results.filter(r => r.ok).length
  return {
    metric: 'voice_command_item_checked_success_rate',
    value: round(passed / results.length),
    unit: 'share of corpus commands',
    provider: 'mock',
    corpus: 'scripts/metrics/corpus/voice-commands.json',
    cases: results.length,
    passed,
    failures: results.filter(r => !r.ok),
    date: today()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await measureVoice(), null, 2))
}
