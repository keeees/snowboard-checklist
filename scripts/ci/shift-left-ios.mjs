import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(process.argv[2] || process.cwd())
const read = (rel) => {
  const path = resolve(root, rel)
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

const css = read('docs/styles.css')
const html = read('docs/index.html')
const uitest = read('scripts/ci/ChecklistPathUITests.swift')
const runner = read('scripts/ci/run-ios-uitests.sh')
const native = read('apps/mobile/ios/App/App/CapacitorView.swift')
const workflow = read('.github/workflows/native-check.yml')
const appjs = read('docs/app.js')
const before = (css.match(/body::before\s*\{[^}]*\}/s) || [''])[0]

const checks = [
  {
    id: 'status-bar-overlay',
    failures: ['52722616651 c650334', '52723415215 362692d'],
    reason: 'Content is drawn under the status bar',
    ok: /viewport-fit=cover/.test(html) && /position:\s*fixed/.test(before) && /height:\s*env\(safe-area-inset-top\)/.test(before) && /status_bar/.test(workflow) && !/--batteryState|--batteryLevel/.test(workflow)
  },
  {
    id: 'add-item-form-opens',
    failures: ['52722624519 c650334'],
    reason: 'Add item form did not open',
    ok: /id="addItemBtn"/.test(html) && /scrollTo\(addButton\)/.test(uitest) && /func isInVisibleContent/.test(uitest) && /thenDragTo/.test(uitest) && /Add item form did not open/.test(uitest)
  },
  {
    id: 'blank-added-item-screenshot',
    failures: ['52727290697 98ead72'],
    reason: 'Screenshot 06-item-added is blank',
    ok: /XCTAssertTrue\(rendered/.test(uitest) && /redrawInitialContent/.test(native)
  },
  {
    id: 'checkbox-fully-visible',
    failures: ['52737905102 841db0a'],
    reason: 'Item 勾选 单板雪板 did not become checked',
    ok: /func isInVisibleContent/.test(uitest) && /scrollTo\(checkbox\)/.test(uitest) && /is not fully visible above the dock/.test(uitest)
  },
  {
    id: 'first-launch-blank-recovery',
    failures: ['52776416569 48399a8'],
    reason: 'first-launch screenshot stayed blank for 60s',
    ok: /redrawInitialContent/.test(native) && /checkInitialContent/.test(native) && /wait-first-paint\.mjs/.test(workflow)
  },
  {
    id: 'simulator-discovery-retry',
    failures: ['52786465964 c5934a2'],
    reason: 'Unable to find a device matching the provided destination specifier',
    ok: /Unable to find a device matching the provided destination specifier/.test(runner) && /status"? -eq 70/.test(runner) && /Retrying/.test(runner)
  },
  {
    id: 'item-name-paste',
    failures: ['52845019736 bd7e935'],
    reason: 'Item name was not entered',
    ok: /UIPasteboard\.general\.string = addedItem/.test(uitest) && /typeKey\("v", modifierFlags: \.command\)/.test(uitest)
  },
  {
    id: 'discovery-stderr-captured',
    failures: ['52859272837 3e4bc55'],
    reason: 'simulator discovery error was written to stderr and retry did not see it',
    ok: /2>&1 \| tee "\$log"/.test(runner)
  },
  {
    id: 'simctl-screenshot-instead-of-xctest',
    failures: ['52864884772 ff3b09d'],
    reason: 'Failed to get screenshot: Timed out while requesting screenshot',
    ok: (/"simctl", "io"/.test(runner) || /simctl io/.test(runner)) && /func captureScreen/.test(uitest) && !uitest.split('\n').some(line => !line.trim().startsWith('//') && line.includes('XCUIScreen.main.screenshot()'))
  },
  {
    id: 'settle-excludes-capture-latency',
    failures: ['52878251270 e6ee91d'],
    reason: 'Screenshot 03-item-checked did not settle',
    ok: /captureStarted/.test(uitest) && /deadline = deadline\.addingTimeInterval/.test(uitest) && /stable >= 2/.test(uitest)
  },
  {
    id: 'host-capture-handshake',
    failures: ['52878258226 e6ee91d', '52882099664 79d10d6'],
    reason: 'Simulator screenshot for 01-launch was not captured',
    ok: /start_new_session=True/.test(runner) && /killpg/.test(runner) && /ios-snap-response/.test(uitest)
  },
  {
    id: 'paste-menu-fallback',
    failures: ['52902491950 8b9701d'],
    reason: 'Item name was not entered; Command-V opened the Paste menu',
    ok: /menuItems\["Paste"\]/.test(uitest) && /pasteItem\.tap\(\)/.test(uitest)
  },
  {
    id: 'dropped-paste-retry',
    failures: ['52937720202 2667b2d'],
    reason: 'Item name was not entered; Command-V left the field empty and no Paste menu appeared',
    ok: /attempt in 0\.\.\.1/.test(uitest) && /observed value/.test(uitest) && /value == %@/.test(uitest)
  },
  {
    id: 'late-paste-after-focus',
    failures: ['52963337875 3235457'],
    reason: 'A delayed paste was appended again after the field regained focus',
    ok: /field\.tap\(\)\s+guard nameIsEmpty\(\)/.test(uitest) && /pasteItem\.waitForExistence[^\n]+nameIsEmpty\(\)/.test(uitest) && /entered = field\.value as\? String == addedItem/.test(uitest)
  },
  {
    id: 'blank-screen-reactivate',
    failures: ['52908009319 0f4ba63'],
    reason: 'Screenshot 03-item-checked is blank',
    ok: /reactivatedForBlank/.test(uitest) && /app\.activate\(\)/.test(uitest) && /is blank/.test(uitest)
  }
]

let failed = 0
for (const check of checks) {
  console.log((check.ok ? 'pass' : 'fail') + ' ' + check.id + ' :: ' + check.failures.join(', ') + ' :: ' + check.reason)
  if (!check.ok) failed++
}
if (failed) {
  console.error('shift-left iOS checks failed: ' + failed)
  process.exit(1)
}
