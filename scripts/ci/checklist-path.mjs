// Drives the main checklist path inside the native WebView through CDP:
// launch -> skip first-run guide -> check an item -> add an item -> relaunch -> verify persistence.
import { writeFileSync } from 'node:fs'
import { sleep } from './webview-cdp.mjs'
import { isExternalRequest } from '../browser-isolation.mjs'

const ADDED_ITEM = 'CI 测试雪蜡'

export async function driveChecklistPath({ connect, relaunch, screenshot, log = console.log, outDir }) {
  const summary = []
  const defects = []
  const note = line => { summary.push(line); log(line) }
  const q = value => JSON.stringify(value)

  const externalRequests = []
  const originalConnect = connect
  connect = async () => {
    const connection = await originalConnect()
    connection.listeners.add(msg => {
      if (msg.method === 'Network.requestWillBeSent') {
        const url = msg.params?.request?.url
        if (url && isExternalRequest(url)) externalRequests.push(url)
      }
    })
    await connection.send('Network.enable')
    return connection
  }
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
  await cdp.evaluate("(() => { const name = document.querySelector('#item-name'); name.value = " + q(ADDED_ITEM) + "; name.dispatchEvent(new Event('input', { bubbles: true })); const category = document.querySelector('#item-category'); if (category && !category.value) { category.value = '其他'; category.dispatchEvent(new Event('input', { bubbles: true })) } [...document.querySelectorAll('#modalRoot form button[type=submit]')].find(b => b.textContent.trim() === '保存').click() })()")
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

  // Layout defect checks. Each failure is recorded and fails the job at the end.
  const layout = {}
  try {
    await cdp.evaluate("(() => { const a = document.querySelector('#assistantClose'); if (a) a.click() })()")
    const scroller = "(() => { const b = document.body; return b.scrollHeight > b.clientHeight + 1 ? b : document.scrollingElement })()"
    await cdp.evaluate("(() => { const items = [...document.querySelectorAll('#checklist .item')].filter(el => el.getClientRects().length); items[items.length - 1].scrollIntoView({ block: 'end' }) })()")
    await sleep(600)
    layout.dock = await cdp.evaluate("(async () => { const b = document.body; const sc = getComputedStyle(b).overflowY === 'auto' ? b : document.scrollingElement; const items = [...document.querySelectorAll('#checklist .item')].filter(el => el.getClientRects().length); const lastEl = items[items.length - 1]; let hits = 0; const names = new Set(); for (let y = 0; y <= sc.scrollHeight; y += 40) { sc.scrollTop = y; const d = document.querySelector('.dock nav').getBoundingClientRect(); for (let yy = d.top + 2; yy < innerHeight - 1; yy += 6) { for (const x of [innerWidth * 0.1, innerWidth * 0.3, innerWidth * 0.5, innerWidth * 0.75]) { const el = document.elementFromPoint(x, yy); const item = el && el.closest && el.closest('#checklist .item, .group'); if (item) { hits++; names.add(String(item.className)) } } } } lastEl.scrollIntoView({ block: 'end' }); await new Promise(r => setTimeout(r, 300)); const l = lastEl.getBoundingClientRect(); const d = document.querySelector('.dock nav').getBoundingClientRect(); const lastVisibleAboveDock = l.bottom <= d.top + 1 && l.bottom > 0; return { paintedBehindDock: hits, names: [...names], lastTop: Math.round(l.top), lastBottom: Math.round(l.bottom), dockTop: Math.round(d.top), lastVisibleAboveDock, clear: hits === 0 && lastVisibleAboveDock, lastText: lastEl.textContent.trim().slice(0, 30) } })()")
    await screenshot('09-scrolled-to-end-dock-check')
    note('Dock check: ' + JSON.stringify(layout.dock))
    if (!layout.dock.clear) defects.push('Last checklist item is covered by the bottom dock: ' + JSON.stringify(layout.dock))

    layout.safeArea = await cdp.evaluate("(() => { const probe = document.createElement('div'); probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden'; document.body.append(probe); const inset = probe.getBoundingClientRect().height; probe.remove(); const top = Math.max(inset, document.body.getBoundingClientRect().top); const hits = []; for (let y = 1; y < Math.max(1, top - 1); y += 4) { for (const x of [innerWidth * 0.25, innerWidth * 0.5, innerWidth * 0.75]) { const el = document.elementFromPoint(x, y); if (el && el !== document.documentElement && el !== document.body && !hits.includes(el.className || el.tagName)) hits.push(String(el.className || el.tagName)) } } return { insetTop: Math.round(inset), bodyTop: Math.round(document.body.getBoundingClientRect().top), contentInSafeArea: hits } })()")
    await screenshot('10-scrolled-safe-area-check')
    note('Safe-area check: ' + JSON.stringify(layout.safeArea))
    if (layout.safeArea.contentInSafeArea.length) defects.push('Content is drawn inside the top safe area: ' + JSON.stringify(layout.safeArea))

    await cdp.evaluate("document.querySelector('#addItemBtn').scrollIntoView({ block: 'center' }); document.querySelector('#addItemBtn').click()")
    await cdp.waitFor("!!document.querySelector('#item-name')", 'add-item form for keyboard check')
    await cdp.evaluate("document.querySelector('#item-name').focus()")
    await sleep(1500)
    layout.keyboard = await cdp.evaluate("(() => { const save = [...document.querySelectorAll('#modalRoot button')].find(b => b.textContent.trim() === '保存'); const r = save.getBoundingClientRect(); const vv = window.visualViewport; const visibleBottom = vv ? vv.offsetTop + vv.height : innerHeight; const cx = r.left + r.width / 2, cy = r.top + r.height / 2; const hit = document.elementFromPoint(cx, cy); return { saveTop: Math.round(r.top), saveBottom: Math.round(r.bottom), visibleBottom: Math.round(visibleBottom), innerHeight, keyboardInset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(), hittable: r.bottom <= visibleBottom + 1 && r.top >= 0 && !!hit && (hit === save || save.contains(hit)) } })()")
    await screenshot('11-add-item-keyboard-check')
    note('Keyboard check: ' + JSON.stringify(layout.keyboard))
    if (!layout.keyboard.hittable) defects.push('保存 is not hittable with the keyboard up: ' + JSON.stringify(layout.keyboard))
    await cdp.evaluate("(() => { const c = [...document.querySelectorAll('#modalRoot button')].find(b => /取消|关闭/.test(b.textContent)); if (c) c.click(); else document.querySelector('#item-name').blur() })()")
  } catch (error) {
    defects.push('Layout checks could not run: ' + error.message)
  }
  if (outDir) writeFileSync(outDir + '/layout-checks.json', JSON.stringify(layout, null, 2) + '\n')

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

  const network = { metric: 'external_network_requests_from_tests', value: externalRequests.length, target: 0, external: externalRequests }
  note('External network check: ' + JSON.stringify(network))
  if (outDir) writeFileSync(outDir + '/network-requests.json', JSON.stringify(network, null, 2) + '\n')
  if (externalRequests.length) defects.push('External network requests during Android test: ' + JSON.stringify(externalRequests))

  if (!after.checkedPersisted) throw new Error('Checked item ' + q(target) + ' did not persist across relaunch')
  if (!after.addedPersisted) throw new Error('Added item ' + q(ADDED_ITEM) + ' did not persist across relaunch')
  if (after.guideVisible) defects.push('First-run guide prompt reappeared after it was skipped and the app relaunched')
  note('PASS: checked item and added item both persisted across relaunch')
  if (defects.length) note('Observed issues: ' + JSON.stringify(defects))
  if (defects.length) throw new Error('Defects found: ' + JSON.stringify(defects))
  if (outDir) writeFileSync(outDir + '/summary.txt', summary.join('\n') + '\n')
  return { summary, defects }
}
