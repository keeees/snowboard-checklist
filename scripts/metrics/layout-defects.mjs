// layout_defects: counts the four known layout defects that are still present. Target 0.
//  1. dock_covers_last_item   - no checklist row or group may be painted behind the bottom dock at any scroll
//                               position, and the last checklist item must be visible above the dock
//  2. content_under_status_bar - with a 59px top safe area, scrolled content must stay below the safe-area top
//  3. save_covered_by_keyboard - with the add-item form open and a 336px keyboard simulated on the visual viewport,
//                               the 保存 button must be inside the visible area and hittable
//  4. blank_first_launch      - the iOS first-launch screenshot (LAYOUT_FIRST_LAUNCH, or the newest
//                               ski-ci-artifacts/*/ios/00-first-launch.png) must not be blank
// Usage: node scripts/metrics/layout-defects.mjs   (expects dist/ from npm run build)
import { existsSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { startServers, launchBrowser, repoRoot, today } from './common.mjs'
import { blankScore } from '../ci/png-blank.mjs'

const KEYBOARD = 336
const SAFE_TOP = 59

function newestFirstLaunch() {
  if (process.env.LAYOUT_FIRST_LAUNCH) return process.env.LAYOUT_FIRST_LAUNCH
  const root = resolve(repoRoot, '..', 'ski-ci-artifacts')
  if (!existsSync(root)) return null
  const found = []
  for (const dir of readdirSync(root)) {
    const p = resolve(root, dir, 'ios', '00-first-launch.png')
    if (existsSync(p)) found.push(p)
  }
  found.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  return found[0] || null
}

async function openApp(browser, baseURL) {
  const context = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: SAFE_TOP, bottom: 34, left: 0, right: 0 } })
  await page.goto(baseURL)
  await page.waitForSelector('#tripTitle')
  const skip = page.locator('#skipGuide')
  if (await skip.isVisible().catch(() => false)) await skip.click()
  await page.waitForSelector('#checklist input[type=checkbox]')
  return { context, page }
}

export async function measureLayoutDefects() {
  const servers = await startServers({ proxy: false })
  const browser = await launchBrowser()
  const checks = {}
  try {
    const { context, page } = await openApp(browser, servers.baseURL)

    // Dock: scroll through the whole page and hit-test the dock band. Any checklist row or group
    // that is actually painted there (not clipped away) counts as covered by the dock.
    checks.dock_covers_last_item = await page.evaluate(async () => {
      const b = document.body
      const sc = getComputedStyle(b).overflowY === 'auto' ? b : document.scrollingElement
      const items = [...document.querySelectorAll('#checklist .item')].filter(el => el.getClientRects().length)
      items[items.length - 1].scrollIntoView({ block: 'end' })
      const last = items[items.length - 1].getBoundingClientRect()
      const dockRect = document.querySelector('.dock nav').getBoundingClientRect()
      let hits = 0
      const names = new Set()
      const max = sc.scrollHeight
      for (let y = 0; y <= max; y += 40) {
        sc.scrollTop = y
        const d = document.querySelector('.dock nav').getBoundingClientRect()
        for (let yy = d.top + 2; yy < innerHeight - 1; yy += 6) {
          for (const x of [innerWidth * 0.1, innerWidth * 0.3, innerWidth * 0.5, innerWidth * 0.75]) {
            const el = document.elementFromPoint(x, yy)
            const item = el && el.closest && el.closest('#checklist .item, .group')
            if (item) { hits++; names.add(String(item.className)) }
          }
        }
      }
      items[items.length - 1].scrollIntoView({ block: 'end' })
      const lastAfter = items[items.length - 1].getBoundingClientRect()
      const lastVisibleAboveDock = lastAfter.bottom <= dockRect.top + 1 && lastAfter.bottom > 0
      return { defect: hits > 0 || !lastVisibleAboveDock, paintedBehindDock: hits, names: [...names], lastBottom: Math.round(lastAfter.bottom), dockTop: Math.round(dockRect.top), lastVisibleAboveDock }
    })

    checks.content_under_status_bar = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden'
      document.body.append(probe)
      const inset = probe.getBoundingClientRect().height
      probe.remove()
      const hits = []
      for (let y = 1; y < inset - 1; y += 4) {
        for (const x of [innerWidth * 0.25, innerWidth * 0.5, innerWidth * 0.75]) {
          const el = document.elementFromPoint(x, y)
          if (el && el !== document.documentElement && el !== document.body) {
            const name = String(el.className || el.tagName)
            if (!hits.includes(name)) hits.push(name)
          }
        }
      }
      return { defect: hits.length > 0, insetTop: Math.round(inset), bodyTop: Math.round(document.body.getBoundingClientRect().top), contentInSafeArea: hits }
    })

    await page.evaluate(() => { document.querySelector('#addItemBtn').scrollIntoView({ block: 'center' }); document.querySelector('#addItemBtn').click() })
    await page.waitForSelector('#item-name')
    await page.evaluate(kb => {
      const vv = window.visualViewport
      Object.defineProperty(vv, 'height', { configurable: true, get: () => window.innerHeight - kb })
      vv.dispatchEvent(new Event('resize'))
      document.querySelector('#item-name').focus()
    }, KEYBOARD)
    await page.waitForTimeout(500)
    checks.save_covered_by_keyboard = await page.evaluate(kb => {
      const save = [...document.querySelectorAll('#modalRoot button')].find(b => b.textContent.trim() === '保存')
      const r = save.getBoundingClientRect()
      const visibleBottom = innerHeight - kb
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      const hittable = r.bottom <= visibleBottom + 1 && r.top >= 0 && !!hit && (hit === save || save.contains(hit))
      return { defect: !hittable, saveBottom: Math.round(r.bottom), visibleBottom: Math.round(visibleBottom), keyboardInset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim() }
    }, KEYBOARD)
    await context.close()
  } finally {
    await browser.close()
    await servers.stop()
  }

  const shot = newestFirstLaunch()
  if (shot) {
    const score = blankScore(shot)
    checks.blank_first_launch = { defect: score.blank, screenshot: shot, nonDominantRatio: score.nonDominantRatio }
  } else {
    checks.blank_first_launch = { defect: true, screenshot: null, note: 'no iOS first-launch screenshot found' }
  }

  const value = Object.values(checks).filter(c => c.defect).length
  return { metric: 'layout_defects', value, target: 0, checks, date: today() }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await measureLayoutDefects(), null, 2))
}
