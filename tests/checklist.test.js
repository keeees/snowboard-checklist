import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import html from '../docs/index.html?raw'

const find = selector => document.querySelector(selector)
const click = selector => find(selector).click()
const titles = () => [...document.querySelectorAll('.tab-name')].map(button => button.textContent)
const tripTab = name => [...document.querySelectorAll('.trip-tab')].find(tab => tab.querySelector('.tab-name').textContent === name)

async function openPage() {
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
  vi.resetModules()
  await import('../docs/app.js')
}

beforeEach(async () => {
  localStorage.clear()
  await openPage()
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function createTrip(name) {
  click('#addTripBtn')
  find('#trip-name').value = name
  click('#modalRoot button[type="submit"]')
}

function ensureStored() {
  const existing = localStorage.key(0)
  if (existing) return existing
  click('input[aria-label="勾选 单板雪板"]')
  return localStorage.key(0)
}

async function loadTrips(count) {
  click('#cloneTripBtn')
  const key = localStorage.key(0)
  const data = JSON.parse(localStorage.getItem(key))
  while (data.trips.length < count) {
    const id = 'test-' + data.trips.length
    data.trips.push({ id, name: '行程 ' + id, items: [] })
  }
  localStorage.setItem(key, JSON.stringify(data))
  await openPage()
  return key
}

test('a timer from the previous page cannot clear a new storage failure message', async () => {
  vi.useFakeTimers()
  try {
    createTrip('第一次打开')
    vi.advanceTimersByTime(2900)
    await openPage()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new DOMException('full', 'QuotaExceededError') })
    createTrip('刷新后')
    expect(find('#toast').textContent).toContain('保存失败')
    vi.advanceTimersByTime(100)
    expect(find('#toast').textContent).toContain('保存失败')
    vi.advanceTimersByTime(2900)
    expect(find('#toast').hidden).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

test('a failed write keeps the draft open, preserves the active checklist and allows retry', async () => {
  const start = titles()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Storage full', 'QuotaExceededError')
  })
  createTrip('长白山')
  expect(find('#toast').textContent).toContain('保存失败')
  expect(titles()).toEqual(start)
  expect(find('#trip-name').value).toBe('长白山')
  click('#modalRoot button[type="submit"]')
  await openPage()
  expect(find('#tripTitle').textContent).toBe('长白山')
  expect(titles()).toHaveLength(start.length + 1)
})

test('clone cannot save a 101st list or hide the other 100 on reload', async () => {
  const key = await loadTrips(100)
  const before = localStorage.getItem(key)
  click('#cloneTripBtn')
  expect(find('#toast').textContent).toContain('100')
  expect(localStorage.getItem(key)).toBe(before)
  await openPage()
  expect(titles()).toHaveLength(100)
})

test('over-limit checklists written by the old version remain accessible', async () => {
  await loadTrips(101)
  expect(titles()).toHaveLength(101)
  expect(titles().some(title => title.includes('行程 test-100'))).toBe(true)
})

test('new trip keeps the edited template, resets packing and clears previous filters', async () => {
  click('#checklist .item-edit')
  find('#item-name').value = '我的雪板'
  click('#modalRoot button[type="submit"]')
  click('input[aria-label="勾选 我的雪板"]')
  await openPage()
  expect(find('input[aria-label="勾选 单板雪板"]')).toBeNull()
  click('.filter[data-filter="done"]')
  createTrip('本周末')
  expect(find('input[aria-label="勾选 我的雪板"]').checked).toBe(false)
  expect(find('#packedCount').textContent).toBe('0')
  expect(find('.filter.active').dataset.filter).toBe('all')
})

test('group add preselects its own editable category', () => {
  const group = find('.group-head h3').textContent
  click('.group-head button')
  expect(find('#item-category').value).toBe(group)
  find('#item-category').value = '随身物品'
  find('#item-name').value = '润唇膏'
  click('#modalRoot button[type="submit"]')
  expect(find('input[aria-label="勾选 润唇膏"]').closest('.group').querySelector('h3').textContent).toBe('随身物品')
})

test('archives a trip into its own group and restores it after reload', async () => {
  createTrip('待归档行程')
  expect(find('#tripTitle').textContent).toBe('待归档行程')

  click('#archiveTripBtn')
  expect(find('#tripTitle').textContent).toBe('多日道内滑雪')
  expect(titles()).toContain('待归档行程')
  expect([...document.querySelectorAll('.trip-tab-label')].map(label => label.textContent)).toContain('已归档')
  expect(JSON.parse(localStorage.getItem(localStorage.key(0))).trips.find(trip => trip.name === '待归档行程').archived).toBe(true)

  tripTab('待归档行程').click()
  expect(find('#archiveTripBtn').textContent).toBe('恢复归档')
  await openPage()
  tripTab('待归档行程').click()
  expect(find('#tripTitle').textContent).toBe('待归档行程')
  expect(find('#archiveTripBtn').textContent).toBe('恢复归档')

  click('#archiveTripBtn')
  expect(find('#archiveTripBtn').textContent).toBe('归档')
  expect([...document.querySelectorAll('.trip-tab-label')].map(label => label.textContent)).not.toContain('已归档')
})

test('saves and renames a personal template', () => {
  click('#saveTemplateBtn')
  find('#template-name').value = '我的模板'
  click('#modalRoot button[type="submit"]')
  expect(find('#tripTitle').textContent).toBe('我的模板')
  expect(find('#renameTripBtn').hidden).toBe(false)

  click('#renameTripBtn')
  find('#trip-name').value = '我的改名模板'
  click('#modalRoot button[type="submit"]')
  expect(find('#tripTitle').textContent).toBe('我的改名模板')
  expect(titles()).toContain('我的改名模板')
})

test('a failed trip switch leaves the visible and saved trip unchanged', () => {
  const key = ensureStored()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Storage full', 'QuotaExceededError')
  })
  click('button[aria-label="雪场当天随身"]')
  expect(find('#tripTitle').textContent).toBe('多日道内滑雪')
  expect(JSON.parse(localStorage.getItem(key)).activeId).toBe('sb-resort')

  click('button[aria-label="雪场当天随身"]')
  expect(find('#tripTitle').textContent).toBe('雪场当天随身')
})

test('a failed backcountry toggle restores the checkbox and list', () => {
  click('button[aria-label="多日道内滑雪"]')
  const toggle = find('#backcountryInput')
  expect(toggle.checked).toBe(false)
  toggle.click()
  expect(toggle.checked).toBe(true)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Storage full', 'QuotaExceededError')
  })
  toggle.click()
  expect(toggle.checked).toBe(true)
  expect(find('input[aria-label="勾选 雪崩信标"]')).not.toBeNull()
})

test('cloning a maximum-length trip keeps the clone valid after reload', async () => {
  const longName = '行'.repeat(500)
  createTrip(longName)
  click('#cloneTripBtn')
  const cloneName = find('#tripTitle').textContent
  expect(cloneName.length).toBe(500)
  expect(cloneName.endsWith('（副本）')).toBe(true)
  await openPage()
  expect(find('#tripTitle').textContent).toBe(cloneName)
})

test('adding an item at the per-checklist limit is rejected', async () => {
  const key = ensureStored()
  const data = JSON.parse(localStorage.getItem(key))
  const trip = data.trips.find(entry => entry.id === 'sb-resort')
  while (trip.items.length < 1000) {
    const index = trip.items.length
    trip.items.push({ id: 'limit-item-' + index, category: '补给', name: '补给 ' + index, checked: false })
  }
  localStorage.setItem(key, JSON.stringify(data))
  await openPage()
  click('#addItemBtn')
  find('#item-name').value = '超出上限的装备'
  find('#item-category').value = '补给'
  click('#modalRoot button[type="submit"]')
  expect(find('#toast').textContent).toContain('1000')
  expect(JSON.parse(localStorage.getItem(key)).trips.find(entry => entry.id === 'sb-resort').items).toHaveLength(1000)
})

test('opening another modal cleans up the previous modal', () => {
  click('#saveTemplateBtn')
  expect(find('#modalRoot .modal h3').textContent).toBe('另存为模板')
  click('#addTripBtn')
  expect(find('#modalRoot .modal h3').textContent).toBe('新建行程')
  expect(document.querySelectorAll('#modalRoot .modal-backdrop')).toHaveLength(1)
})

test('deleting the only imported custom list restores the presets', async () => {
  const key = ensureStored()
  localStorage.setItem(key, JSON.stringify({
    trips: [{ id: 'only-trip', name: '唯一行程', kind: 'trip', items: [{ id: 'only-item', category: '核心雪具', name: '雪板', checked: false }] }],
    activeId: 'only-trip'
  }))
  await openPage()
  expect(find('#tripTitle').textContent).toBe('唯一行程')
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  click('#deleteTripBtn')
  expect(find('#tripTitle').textContent).toBe('多日道内滑雪')
  expect(titles()).toHaveLength(10)
})

test('successful import resets the search and filter view', async () => {
  const key = ensureStored()
  click('.filter[data-filter="done"]')
  find('#searchInput').value = '雪板'
  find('#searchInput').dispatchEvent(new Event('input', { bubbles: true }))
  const data = JSON.parse(localStorage.getItem(key))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  data.activeId = 'sb-day'
  const file = new File([JSON.stringify({ version: 'v1.2.0', ...data })], 'backup.json', { type: 'application/json' })
  const input = find('#importInput')
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await vi.waitFor(() => expect(find('#tripTitle').textContent).toBe('雪场当天随身'))
  expect(find('.filter.active').dataset.filter).toBe('all')
  expect(find('#searchInput').value).toBe('')
})

test('the snowboard edition opens on a resort list with five snowboard scenes and access to five ski scenes', () => {
  expect(find('#tripTitle').textContent).toBe('多日道内滑雪')
  const snowboard = ['多日道内滑雪', '野雪滑行', '出国滑雪', '雪场当天随身', '室内练习']
  expect(titles()).toEqual([...snowboard, '道外深粉野雪', '道内雪场一日滑行', '远途多日滑雪', '室内雪场 / 轻装练习', '新疆滑雪'])
  for (const scene of snowboard) {
    click('button[aria-label="' + scene + '"]')
    const items = find('#checklist').textContent
    expect(items).not.toMatch(/雪杖|雪仗|双板/)
    if (scene !== '雪场当天随身') {
      expect(items).toContain('单板雪鞋')
      expect(items).toContain('单板固定器')
    }
    if (scene === '野雪滑行') {
      for (const item of ['雪崩信标', '探杆', '雪铲']) expect(items).toContain(item)
    } else expect(items).not.toContain('雪崩信标')
    if (scene === '出国滑雪') expect(items).toContain('护照')
    if (scene === '雪场当天随身') expect(items).toContain('雪卡')
    if (scene === '室内练习') expect(items).toContain('现场可租')
  }
})

test('binding stance follows a template, stays independent per trip and keeps zero and negative angles', async () => {
  click('#editSetupBtn')
  find('#stance').value = 'goofy'
  find('#frontAngle').value = '18'
  find('#rearAngle').value = '-6'
  find('#stanceWidth').value = '54.5'
  click('#modalRoot button[type="submit"]')
  createTrip('二月滑雪')
  expect(find('#setupSummary').textContent).toContain('右脚在前')
  expect(find('#setupSummary').textContent).toContain('-6°')
  expect(find('#setupSummary').textContent).toContain('54.5 cm')
  click('#editSetupBtn')
  find('#rearAngle').value = '0'
  click('#modalRoot button[type="submit"]')
  await openPage()
  expect(find('#setupSummary').textContent).toContain('0°')
  click('button[aria-label="多日道内滑雪"]')
  expect(find('#setupSummary').textContent).toContain('-6°')
  createTrip('三月滑雪')
  expect(find('#setupSummary').textContent).toContain('-6°')
})

async function importBackup(data) {
  const input = find('#importInput')
  const file = new File([JSON.stringify(data)], 'backup.json', { type: 'application/json' })
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

test('a cancelled backup import does not replace local trips, and an old ski backup keeps the snowboard presets', async () => {
  createTrip('本机行程')
  const before = localStorage.getItem(localStorage.key(0))
  const data = { version: 'v1.1.0', activeId: 'multi', trips: [
    { id: 'multi', preset: true, name: '我的旧版清单', items: [{ id: 'old01', name: '双板装备', category: '装备', checked: true }] }
  ] }
  const consent = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  await importBackup(data)
  await vi.waitFor(() => expect(consent).toHaveBeenCalledTimes(1), { timeout: 400 })
  expect(localStorage.getItem(localStorage.key(0))).toBe(before)
  await importBackup(data)
  await vi.waitFor(() => expect(find('#tripTitle').textContent).toBe('我的旧版清单'))
  expect(find('#packedCount').textContent).toBe('1')
  await openPage()
  expect(titles()).toHaveLength(11)
  click('button[aria-label="多日道内滑雪"]')
  expect(find('#checklist').textContent).toContain('单板固定器')
  expect(find('#checklist').textContent).not.toContain('双板装备')
})

test.each([
  { trips: [] },
  { trips: [{ id: 'bad', name: '错误设置', setup: { stance: 'regular', frontAngle: 720 }, items: [] }] }
])('a malformed import cannot replace the saved checklist', async data => {
  createTrip('保留的行程')
  const before = localStorage.getItem(localStorage.key(0))
  const consent = vi.spyOn(window, 'confirm').mockReturnValue(true)
  await importBackup(data)
  await vi.waitFor(() => expect(find('#toast').textContent).toContain('导入失败'), { timeout: 500 })
  expect(consent).not.toHaveBeenCalled()
  expect(localStorage.getItem(localStorage.key(0))).toBe(before)
})

test('v1.4 custom ski lists without poles retain their sport on local upgrade and backup import', async () => {
  const trip = { id: 'custom', name: '旧站自建行程', items: [
    { id: 'board', category: '核心雪具', name: '雪板 / 固定器', checked: true },
    { id: 'boots', category: '核心雪具', name: '雪鞋', checked: false }
  ] }
  const key = 'snowboard-checklist:v1'
  localStorage.setItem(key, JSON.stringify({ trips: [trip] }))
  await openPage()
  expect(find('#editSetupBtn').hidden).toBe(true)
  expect(find('#packedCount').textContent).toBe('1')
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await importBackup({ version: 'v1.4.0', trips: [trip] })
  await vi.waitFor(() => expect(find('#toast').textContent).toBe('备份导入成功'))
  expect(JSON.parse(localStorage.getItem(key)).trips[0].sport).toBe('ski')
  await openPage()
  expect(find('[data-sport="ski"]').getAttribute('aria-pressed')).toBe('true')
  expect(find('#packedCount').textContent).toBe('1')
})

test('an explicit snowboard choice takes precedence over legacy gear names', async () => {
  const trip = { id: 'custom', name: '单板行程', sport: 'snowboard', items: [
    { id: 'board', category: '核心雪具', name: '雪板 / 固定器', checked: true }
  ] }
  localStorage.setItem('snowboard-checklist:v1', JSON.stringify({ trips: [trip] }))
  await openPage()
  expect(find('[data-sport="snowboard"]').getAttribute('aria-pressed')).toBe('true')
})

test('upgrading v1.4 adds skis without resetting edited snowboard gear or the current trip', async () => {
  createTrip('保留行程')
  click('input[aria-label="勾选 单板雪板"]')
  const key = 'snowboard-checklist:v1'
  const data = JSON.parse(localStorage.getItem(key))
  data.trips = data.trips.filter(trip => trip.sport === 'snowboard')
  data.trips.forEach(trip => { delete trip.sport })
  data.trips[0].items[0].name = '原有定制装备'
  localStorage.setItem(key, JSON.stringify(data))
  await openPage()
  expect(find('#tripTitle').textContent).toBe('保留行程')
  expect(find('#packedCount').textContent).toBe('1')
  click('[data-sport="ski"]')
  expect(find('#tripTitle').textContent).toBe('道外深粉野雪')
  click('[data-sport="snowboard"]')
  expect(find('#tripTitle').textContent).toBe('保留行程')
  click('button[aria-label="多日道内滑雪"]')
  expect(find('#checklist').textContent).toContain('原有定制装备')
})

test('failed save preserves selected advice and a template never copies the location or dates', async () => {
  createTrip('个人行程')
  click('#adviceBtn')
  find('#destination').value = '崇礼'
  find('#departure').value = '2027-01-01'
  find('#returnDate').value = '2027-01-04'
  click('.advice-actions .ghost-btn')
  click('.advice-results input')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new DOMException('full', 'QuotaExceededError') })
  click('#modalRoot button[type=submit]')
  expect(find('.advice-results input').checked).toBe(true)
  expect(find('#checklist').textContent).not.toContain('备用排汗内层')
  click('#modalRoot button[type=submit]')
  click('#cloneTripBtn')
  await openPage()
  expect(find('#planSummary').textContent).toContain('崇礼')
  expect(find('#checklist').textContent).toContain('备用排汗内层')
  click('#saveTemplateBtn')
  find('#template-name').value = '下次用'
  click('#modalRoot button[type=submit]')
  createTrip('新行程')
  const data = JSON.parse(localStorage.getItem('snowboard-checklist:v1'))
  expect(data.trips.find(trip => trip.name === '下次用').plan).toBeUndefined()
  expect(data.trips.find(trip => trip.name === '新行程').plan).toBeUndefined()
  expect(find('#checklist').textContent).toContain('备用排汗内层')
})

test('editing a destination discards in-flight lookups even if a late response arrives', async () => {
  const { promise, resolve } = Promise.withResolvers()
  const lookup = vi.fn(() => promise)
  vi.stubGlobal('fetch', lookup)
  try {
    createTrip('周末')
    click('#adviceBtn')
    find('#destination').value = '崇礼'
    find('#departure').value = '2027-01-01'
    find('#returnDate').value = '2027-01-04'
    click('.advice-actions .primary-btn')
    find('#destination').value = '白马村'
    find('#destination').dispatchEvent(new Event('input'))
    expect(lookup.mock.calls[0][1].signal.aborted).toBe(true)
    resolve(Response.json({ results: [{ name: '崇礼', latitude: 41, longitude: 115 }] }))
    await new Promise(done => setTimeout(done, 0))
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(find('.advice-status').textContent).toBe('')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('two independent trips and a copy retain their own progress with optional avalanche gear', async () => {
  click('#backcountryInput')
  click('input[aria-label="勾选 雪崩信标"]')
  createTrip('第一趟')
  expect(find('#packedCount').textContent).toBe('0')
  expect(find('#unpackedCount').textContent).toBe('29')
  click('input[aria-label="勾选 单板雪板"]')
  expect(find('.group .item:last-child input').checked).toBe(true)
  click('#cloneTripBtn')
  expect(find('#packedCount').textContent).toBe('1')
  click('#backcountryInput')
  click('input[aria-label="勾选 头盔"]')
  expect(find('.trip-tab.active small').textContent).toBe('2/22')
  click('button[aria-label="多日道内滑雪"]')
  createTrip('第二趟')
  await openPage()
  expect(find('#packedCount').textContent).toBe('0')
  expect(tripTab('第一趟').querySelector('small').textContent).toBe('1/29')
  expect(tripTab('第一趟（副本）').querySelector('small').textContent).toBe('2/22')
})

test('unsupported backup version is rejected without calling confirm or altering saved trips', async () => {
  createTrip('保留的行程')
  const before = localStorage.getItem(localStorage.key(0))
  const consent = vi.spyOn(window, 'confirm').mockReturnValue(true)
  await importBackup({ version: 'v99.0.0', trips: [{ id: 't1', name: '新行程', items: [] }] })
  await vi.waitFor(() => expect(find('#toast').textContent).toContain('备份版本不受支持'), { timeout: 500 })
  expect(consent).not.toHaveBeenCalled()
  expect(localStorage.getItem(localStorage.key(0))).toBe(before)
  expect(find('#tripTitle').textContent).toBe('保留的行程')
})

test('oversized backup file is rejected without calling confirm or altering saved trips', async () => {
  createTrip('保留的行程')
  const before = localStorage.getItem(localStorage.key(0))
  const consent = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const input = find('#importInput')
  const file = new File(['{}'], 'huge.json', { type: 'application/json' })
  Object.defineProperty(file, 'size', { value: 16 * 1024 * 1024 + 1 })
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await vi.waitFor(() => expect(find('#toast').textContent).toContain('16 MB'), { timeout: 500 })
  expect(consent).not.toHaveBeenCalled()
  expect(localStorage.getItem(localStorage.key(0))).toBe(before)
})

test('corrupted JSON backup is rejected without calling confirm or altering saved trips', async () => {
  createTrip('保留的行程')
  const before = localStorage.getItem(localStorage.key(0))
  const consent = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const input = find('#importInput')
  const file = new File(['{not-valid-json'], 'broken.json', { type: 'application/json' })
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await vi.waitFor(() => expect(find('#toast').textContent).toContain('备份格式不正确'), { timeout: 500 })
  expect(consent).not.toHaveBeenCalled()
  expect(localStorage.getItem(localStorage.key(0))).toBe(before)
})

test('failed storage write during import rolls back state and preserves previous checklist', async () => {
  createTrip('写盘前行程')
  const before = localStorage.getItem(localStorage.key(0))
  const beforeTitles = titles()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Storage full', 'QuotaExceededError')
  })
  await importBackup({
    version: 'v1.2.0',
    trips: [{ id: 'imported-1', name: '导入失败行程', items: [] }]
  })
  await vi.waitFor(() => expect(find('#toast').textContent).toContain('保存失败'), { timeout: 500 })
  expect(localStorage.getItem(localStorage.key(0))).toBe(before)
  expect(find('#tripTitle').textContent).toBe('写盘前行程')
  expect(titles()).toEqual(beforeTitles)
})

test('legacy multi keeps its avalanche toggle and checked items across upgrades', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await importBackup({ version: 'v1.0.0', trips: [{ id: 'multi', name: '远途多日滑雪', items: [
    { id: 'legacy-beacon', name: '雪崩信标', checked: true, category: '雪崩装备' }
  ] }] })
  await vi.waitFor(() => expect(find('#tripTitle').textContent).toBe('远途多日滑雪'))
  expect(find('#backcountryToggle').hidden).toBe(false)
  expect(find('#backcountryInput').checked).toBe(true)
  click('#backcountryInput')
  await openPage()
  expect(find('#backcountryInput').checked).toBe(false)
  expect(find('#packedCount').textContent).toBe('0')
  click('#backcountryInput')
  expect(find('#packedCount').textContent).toBe('1')
})

test.each([
  [false, true],
  [true, false]
])('v1.3 multi with optionalBackcountry=%s restores the switch without losing a deliberate choice', async (optionalBackcountry, enabled) => {
  const trip = {
    id: 'multi', name: '远途多日滑雪', kind: 'trip', preset: false, optionalBackcountry, backcountry: false,
    items: [{ id: 'beacon', name: '雪崩信标', category: '雪崩装备', checked: true, essential: true }]
  }
  localStorage.setItem('snowboard-checklist:v1', JSON.stringify({ activeId: 'multi', trips: [trip] }))
  await openPage()
  expect(find('#backcountryToggle').hidden).toBe(false)
  expect(find('#backcountryInput').checked).toBe(enabled)
  expect(find('#packedCount').textContent).toBe(enabled ? '1' : '0')
  click('#backcountryInput')
  await openPage()
  expect(find('#backcountryInput').checked).toBe(!enabled)
  expect(find('#packedCount').textContent).toBe(enabled ? '0' : '1')
})

test('v1.3 backups infer a bag without losing checked items and reject invalid new bag values', async () => {
  const consent = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const item = { id: 'board', name: '雪板', category: '单板装备', checked: true }
  const trips = [{ id: 'custom', name: '旧行程', items: [item] }]
  await importBackup({ version: 'v1.3.0', trips })
  await vi.waitFor(() => expect(find('#tripTitle').textContent).toBe('旧行程'))
  const before = localStorage.getItem(localStorage.key(0))
  expect(JSON.parse(before).trips[0].items[0]).toMatchObject({ ...item, bag: '单板包' })
  item.bag = '非法值'
  await importBackup({ version: 'v1.4.0', trips })
  await vi.waitFor(() => expect(find('#toast').textContent).toContain('导入失败'))
  expect(consent).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem(localStorage.key(0))).toBe(before)
})

test('undo restores a deleted trip, then expires on the next saved edit', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  createTrip('周末单板')
  click('input[aria-label="勾选 单板固定器"]')
  click('#deleteTripBtn')
  expect(titles()).not.toContain('周末单板')
  click('#toast button')
  await openPage()
  expect(find('#tripTitle').textContent).toBe('周末单板')
  expect(find('#packedCount').textContent).toBe('1')
  click('#resetBtn')
  click('input[aria-label="勾选 头盔"]')
  expect(find('#toast button')).toBeNull()
  expect(find('#packedCount').textContent).toBe('1')
})

test('missing essentials filter follows the backcountry switch and keeps group totals', () => {
  click('input[aria-label="勾选 单板雪板"]')
  click('[data-filter="essential"]')
  expect(find('.group-head span').textContent).toBe('1 / 5')
  expect(find('input[aria-label="勾选 单板雪板"]')).toBeNull()
  expect(find('input[aria-label="勾选 雪崩信标"]')).toBeNull()
  click('#backcountryInput')
  expect(find('input[aria-label="勾选 雪崩信标"]')).not.toBeNull()
  const remaining = document.querySelectorAll('.item').length
  expect(find('[data-filter="essential"]').textContent).toBe('必带缺 ' + remaining)
  for (let i = 0; i < remaining; i++) click('.item input')
  expect(find('.empty').textContent).toContain('没有遗漏')
  expect(find('[data-filter="essential"]').textContent).toBe('必带已齐')
  expect(find('#progressText').textContent).not.toBe('100%')
})

test('export filename uses a readable local date instead of a timestamp', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 29, 14, 30))
  URL.createObjectURL = vi.fn(() => 'blob:backup')
  URL.revokeObjectURL = vi.fn()
  const downloads = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { downloads.push(this.download) })
  click('#exportBtn')
  expect(downloads).toEqual(['snowboard-checklist-2026-12-29.json'])
  vi.useRealTimers()
})
