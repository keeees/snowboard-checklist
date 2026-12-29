// Drives the main checklist path inside the native WebView through CDP:
// launch -> skip first-run guide -> check an item -> add an item -> relaunch -> verify persistence.
import { writeFileSync } from 'node:fs'
import { sleep } from './webview-cdp.mjs'

const ADDED_ITEM = 'CI 测试雪蜡'

export async function driveChecklistPath({ connect, relaunch, screenshot, log = console.log, outDir }) {
  const summary = []
  const defects = []
  const note = line => { summary.push(line); log(line) }
  const q = value => JSON.stringify(value)

  let cdp = await connect()
  await cdp.waitFor("document.readyState === 'complete' && !!document.querySelector('#tripTitle') && document.querySelectorAll('#checklist input[type=checkbox]').length > 0", 'checklist to render')
  await sleep(800)
  await screenshot('01-launch')

  const initial = await cdp.evaluate("(() => ({ title: document.querySelector('#tripTitle')?.textContent, url: location.href, items: document.querySelectorAll('#checklist input[type=checkbox]').length, packed: document.querySelector('#packedCount')?.textContent, guideVisible: !document.querySelector('#guidePrompt')?.hidden, native: !!window.Capacitor?.isNativePlatform?.(), platform: window.Capacitor?.getPlatform?.(), viewport: [innerWidth, innerHeight], scrollWidth: document.documentElement.scrollWidth }))()")
  note('Launch: ' + JSON.stringify(initial))
  if (!initial.native) defects.push('Capacitor.isNativePlatform() is false inside the native shell')
  if (initial.scrollWidth > initial.viewport[0] + 1) defects.push('Horizontal overflow on launch: scrollWidth ' + initial.scrollWidth + ' > viewport ' + initial.viewport[0])

  if (initial.guideVisible) {
    await cdp.evaluate("document.querySelector('#skipGuide').click()")
    await cdp.waitFor("document.querySelector('#guidePrompt').hidden === true", 'guide prompt to be skipped')
    note('Skipped first-run guide')
  }
  await screenshot('02-checklist')

  const target = await cdp.evaluate("(() => { const box = [...document.querySelectorAll('#checklist input[type=checkbox]')].find(input => !input.checked && !input.disabled); if (!box) return null; box.scrollIntoView({ block: 'center' }); return box.getAttribute('aria-label') })()")
  if (!target) throw new Error('No unchecked checklist item found')
  await sleep(300)
  const isTarget = "[...document.querySelectorAll('#checklist input[type=checkbox]')].find(input => input.getAttribute('aria-label') === " + q(target) + ")"
  const isAdded = "[...document.querySelectorAll('#checklist input[type=checkbox]')].find(input => input.getAttribute('aria-label') === " + q('勾选 ' + ADDED_ITEM) + ")"
  await cdp.evaluate("(() => { const box = " + isTarget + "; box.click() })()")
  await cdp.waitFor("(() => { const box = " + isTarget + "; return !!box && box.checked })()", 'item to become checked')
  const packedAfterCheck = await cdp.evaluate("document.querySelector('#packedCount')?.textContent")
  note('Checked ' + q(target) + '; packed count now ' + packedAfterCheck)
  await sleep(500)
  await screenshot('03-item-checked')

  await cdp.evaluate("document.querySelector('#addItemBtn').scrollIntoView({ block: 'center' }); document.querySelector('#addItemBtn').click()")
  await cdp.waitFor("!!document.querySelector('#item-name')", 'add-item form')
  await screenshot('04-add-item-form')
  await cdp.evaluate("(() => { const name = document.querySelector('#item-name'); name.value = " + q(ADDED_ITEM) + "; name.dispatchEvent(new Event('input', { bubbles: true })); const category = document.querySelector('#item-category'); if (category && !category.value) { category.value = '其他'; category.dispatchEvent(new Event('input', { bubbles: true })) } document.querySelector('#modalRoot form').requestSubmit() })()")
  await cdp.waitFor("!!(" + isAdded + ")", 'added item to appear')
  note('Added item ' + q(ADDED_ITEM))
  await sleep(500)
  await screenshot('05-item-added')

  const stored = await cdp.evaluate("localStorage.getItem('snowboard-checklist:v1')")
  if (!stored || !stored.includes(ADDED_ITEM)) throw new Error('Added item was not written to localStorage')

  cdp.close()
  note('Relaunching app (terminate + cold start)')
  await relaunch()
  cdp = await connect()
  await cdp.waitFor("document.readyState === 'complete' && document.querySelectorAll('#checklist input[type=checkbox]').length > 0", 'checklist after relaunch')
  await sleep(800)

  const after = await cdp.evaluate("(() => { const boxes = [...document.querySelectorAll('#checklist input[type=checkbox]')]; const checked = " + isTarget + "; const added = " + isAdded + "; return { title: document.querySelector('#tripTitle')?.textContent, items: boxes.length, packed: document.querySelector('#packedCount')?.textContent, checkedPersisted: !!checked && checked.checked, addedPersisted: !!added, guideVisible: !document.querySelector('#guidePrompt')?.hidden } })()")
  note('After relaunch: ' + JSON.stringify(after))
  await cdp.evaluate("(() => { const box = " + isTarget + "; if (box) box.scrollIntoView({ block: 'center' }) })()")
  await sleep(300)
  await screenshot('06-after-relaunch-checked-item')
  await cdp.evaluate("(() => { const box = " + isAdded + "; if (box) box.scrollIntoView({ block: 'center' }) })()")
  await sleep(300)
  await screenshot('07-after-relaunch-added-item')

  try {
    const opened = await cdp.evaluate("(() => { const b = document.querySelector('#assistantOpen'); if (!b) return false; b.click(); return true })()")
    if (opened) {
      await sleep(800)
      await screenshot('08-assistant-panel')
      note('Captured assistant panel')
    } else {
      note('Assistant entry #assistantOpen not found; panel not captured')
    }
  } catch (error) {
    note('Assistant panel capture skipped: ' + error.message)
  }
  cdp.close()

  if (!after.checkedPersisted) throw new Error('Checked item ' + q(target) + ' did not persist across relaunch')
  if (!after.addedPersisted) throw new Error('Added item ' + q(ADDED_ITEM) + ' did not persist across relaunch')
  if (after.guideVisible) defects.push('First-run guide prompt reappeared after it was skipped and the app relaunched')
  note('PASS: checked item and added item both persisted across relaunch')
  if (defects.length) note('Observed issues: ' + JSON.stringify(defects))
  if (outDir) writeFileSync(outDir + '/summary.txt', summary.join('\n') + '\n')
  return { summary, defects }
}
