import { presetTrips as snowboardPresets, skiPresets, backcountryNotice } from './presets.js'
import { bags, suggestedBag, packingStats } from './packing.js'
import { mountAssistant } from './assistant.js'
import { Capacitor } from '@capacitor/core'
import { normalizePlan, tripDays, findPlaces, forecast, suggestGear } from './weather.js'

const APP_VERSION = 'v1.5.0'
const STORAGE_KEY = 'snowboard-checklist:v1'
const GUIDE_KEY = 'snowboard-checklist:guide'
const MAX_STRING_LENGTH = 500
const presetTrips = [...snowboardPresets, ...skiPresets]
const sportNames = { ski: '双板', snowboard: '单板' }
const lastActive = new Map()
const presetsById = new Map(presetTrips.map(trip => [trip.id, trip]))
const defaultId = presetTrips[0].id
const defaultItemOwners = new Map(presetTrips.flatMap(trip => trip.items.map(item => [item.id, trip.id])))

const MAX_TRIPS = 100
const MAX_PERSISTED_TRIPS = 1000
const MAX_ITEMS_PER_TRIP = 1000
const TRIP_KINDS = new Set(['preset', 'trip', 'template'])
const groupHues = new Map([
  ['核心雪具', 'tangerine'], ['保暖分层', 'pink'], ['护具防护', 'sky'], ['电子设备', 'green'], ['证件保险', 'tangerine'],
  ['洗护药品', 'pink'], ['补给', 'green'], ['衣物', 'pink'], ['雪场必备', 'green'], ['随身物品', 'yellow'],
  ['双板包', 'tangerine'], ['行李装备', 'yellow'], ['维护工具', 'sky'], ['旅行用品', 'yellow'], ['防水穿戴', 'pink'], ['换洗衣物', 'green'],
  ['雪崩安全', 'yellow'], ['滑雪装备', 'tangerine'], ['服装', 'pink'], ['安全与应急', 'sky'], ['个人用品', 'pink'], ['安全与通信', 'tangerine'],
  ['单板装备', 'tangerine'], ['护具与雪镜', 'pink'], ['滑雪穿搭', 'sky'], ['雪场随身', 'green'], ['行李与证件', 'yellow'], ['雪崩装备', 'yellow'],
  ['单板包', 'tangerine'], ['贴身携带', 'pink'], ['行李箱', 'sky'], ['随身包', 'green'], ['雪场背包', 'yellow']
])
let storedSnapshot
let storageBlocked = false
let state = loadState()
let currentFilter = 'all'
let query = ''
const toast = document.querySelector('#toast')
let toastTimer
let undoAction = null
let modalCleanup = null

function cloneTrip(trip, options = {}) {
  const kind = options.kind ?? trip.kind
  const resetChecked = options.resetChecked === true
  return {
    ...trip,
    kind,
    plan: kind === 'trip' && trip.plan ? { ...trip.plan } : undefined,
    preset: kind === 'preset',
    archived: kind === 'trip' && trip.archived === true,
    items: trip.items.map(item => ({ ...item, checked: resetChecked ? false : item.checked }))
  }
}

function cloneState(source = state) {
  return { trips: source.trips.map(trip => cloneTrip(trip)), activeId: source.activeId }
}

function isString(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_STRING_LENGTH
}

function isOptionalString(value) {
  return typeof value === 'string' && value.length <= MAX_STRING_LENGTH
}

function normalizeSetup(setup) {
  if (setup == null) return null
  if (!['regular', 'goofy', ''].includes(setup.stance)) throw Error('stance')
  const { stance, frontAngle, rearAngle, stanceWidth } = setup
  for (const angle of [frontAngle, rearAngle]) {
    if (angle !== null && (!Number.isFinite(angle) || Math.abs(angle) > 90)) throw Error('angle')
  }
  if (stanceWidth !== null && (!Number.isFinite(stanceWidth) || stanceWidth < 0.1 || stanceWidth > 120)) throw Error('width')
  if (!stance && frontAngle === null && rearAngle === null && stanceWidth === null) return null
  return { stance, frontAngle, rearAngle, stanceWidth }
}

function normalizeTrip(raw, legacySki) {
  if (!raw || !isString(raw.id) || !isString(raw.name) || !Array.isArray(raw.items) || raw.items.length > MAX_ITEMS_PER_TRIP) throw Error('trip')
  const preset = presetsById.get(raw.id)
  const legacyMulti = raw.id === 'multi'
  if (raw.kind !== undefined && !TRIP_KINDS.has(raw.kind)) throw Error('kind')
  const kind = preset ? 'preset' : (raw.kind === 'template' || raw.template === true ? 'template' : 'trip')
  if (raw.sport !== undefined && !['ski', 'snowboard'].includes(raw.sport)) throw Error('sport')
  for (const key of ['description', 'safety']) if (typeof raw[key] !== 'undefined' && !isOptionalString(raw[key])) throw Error(key)
  for (const key of ['preset', 'backcountry', 'supportsBackcountry', 'optionalBackcountry', 'archived']) if (typeof raw[key] !== 'undefined' && typeof raw[key] !== 'boolean') throw Error(key)
  const items = raw.items.map(item => {
    if (!item || !isString(item.id) || !isString(item.category) || !isString(item.name) || typeof item.checked !== 'boolean') throw Error('item')
    if (typeof item.note !== 'undefined' && !isOptionalString(item.note)) throw Error('note')
    for (const key of ['essential', 'rent']) if (typeof item[key] !== 'undefined' && typeof item[key] !== 'boolean') throw Error(key)
    if (item.bag !== undefined && !bags.includes(item.bag)) throw Error('bag')
    return { id: item.id, category: item.category, name: item.name, note: item.note || '', essential: item.essential === true, rent: item.rent === true, checked: item.checked, bag: item.bag ?? suggestedBag(item.category, item.name) }
  })
  const ski = legacySki || ['powder', 'multi', 'resort', 'indoor'].includes(raw.id) || items.some(item =>
    /雪杖|雪仗|双板/.test(item.name) || (item.category === '核心雪具' && item.name === '雪板 / 固定器')
  )
  return {
    id: raw.id,
    name: raw.name,
    sport: preset?.sport ?? raw.sport ?? (ski ? 'ski' : 'snowboard'),
    description: raw.description || '',
    safety: raw.safety || '',
    kind,
    preset: kind === 'preset',
    archived: kind === 'trip' && raw.archived === true,
    icon: preset?.icon,
    setup: normalizeSetup(raw.setup),
    plan: kind === 'trip' && raw.plan !== undefined ? normalizePlan(raw.plan) : undefined,
    backcountry: raw.id === 'sb-powder' || raw.id === 'ski-powder' || raw.id === 'powder' || (legacyMulti && raw.optionalBackcountry === false) || (raw.backcountry ?? preset?.backcountry ?? legacyMulti),
    optionalBackcountry: preset ? preset.optionalBackcountry : legacyMulti || raw.optionalBackcountry === true,
    items
  }
}

function normalizeState(data, mode = 'load') {
  if (!data || !Array.isArray(data.trips) || !data.trips.length || data.trips.length > MAX_PERSISTED_TRIPS) throw Error('state')
  const tripIds = new Set()
  const itemIds = new Set()
  const trips = data.trips.map(raw => {
    const trip = normalizeTrip(raw, ['v1.0.0', 'v1.1.0', 'v1.2.0'].includes(data.version))
    if (tripIds.has(trip.id)) throw Error('trip id')
    tripIds.add(trip.id)
    trip.items.forEach(item => {
      if (itemIds.has(item.id) || (defaultItemOwners.has(item.id) && defaultItemOwners.get(item.id) !== trip.id)) throw Error('item id')
      itemIds.add(item.id)
    })
    return trip
  })
  if (typeof data.activeId !== 'undefined' && (!isString(data.activeId) || !tripIds.has(data.activeId))) throw Error('active')
  if (mode === 'restore' || (mode === 'load' && trips.some(trip => trip.preset))) {
    for (const preset of presetTrips) {
      if (!tripIds.has(preset.id) && trips.length < MAX_PERSISTED_TRIPS) trips.push(cloneTrip(preset))
    }
  }
  return { trips, activeId: data.activeId || trips[0].id }
}

function defaultState() {
  return { trips: presetTrips.map(trip => cloneTrip(trip)), activeId: defaultId }
}

function blockStorage(message, recoverable = false) {
  storageBlocked = true
  document.querySelector('#storageMessage').textContent = message
  document.querySelector('#downloadOriginal').hidden = !recoverable
  document.querySelector('#startOver').hidden = !recoverable
  document.querySelector('#storageAlert').hidden = false
}

function loadState() {
  try {
    storedSnapshot = localStorage.getItem(STORAGE_KEY)
    if (storedSnapshot === null) return defaultState()
    return normalizeState(JSON.parse(storedSnapshot))
  } catch (error) {
    console.warn('无法读取本地清单', error)
    if (storedSnapshot === undefined) {
      blockStorage('浏览器存储不可用，当前仅可预览。请允许网站存储后重新加载。')
    } else {
      blockStorage('原清单无法读取，已暂停保存。请先下载原始数据，再导入备份或重建清单。', true)
    }
    return defaultState()
  }
}

function commitState(next, successMessage = '', recover = false) {
  if (storageBlocked && !recover) {
    showToast('保存已暂停，请查看页首提示')
    return false
  }
  const raw = JSON.stringify(next)
  try {
    if (localStorage.getItem(STORAGE_KEY) !== storedSnapshot) {
      blockStorage('其他页面已更新清单。请重新加载，避免覆盖最新进度。')
      showToast('清单已在其他页面更新，本次操作未保存')
      return false
    }
    localStorage.setItem(STORAGE_KEY, raw)
  } catch (error) {
    console.warn('无法写入本地清单', error)
    showToast('保存失败，浏览器存储不可用，刚才的修改未应用')
    return false
  }
  storedSnapshot = raw
  state = next
  storageBlocked = false
  document.querySelector('#storageAlert').hidden = true
  if (undoAction) hideToast()
  if (successMessage) showToast(successMessage)
  return true
}

function active() {
  return state.trips.find(trip => trip.id === state.activeId) || state.trips[0]
}

function uniqueId(prefix, used) {
  let id
  let attempt = 0
  do {
    id = prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + (attempt ? '-' + attempt : '')
    attempt += 1
  } while (used.has(id))
  used.add(id)
  return id
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag)
  Object.entries(props).forEach(([key, value]) => {
    if (key === 'class') node.className = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'text') node.textContent = value
    else node.setAttribute(key, value)
  })
  children.forEach(child => node.append(child))
  return node
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(ns, 'use')
  use.setAttribute('href', '#i-' + name)
  svg.append(use)
  return svg
}

function closeModal() {
  if (modalCleanup) {
    modalCleanup()
    modalCleanup = null
  }
  document.querySelector('#modalRoot').replaceChildren()
}

function modalA11y(backdrop, modal, firstInput, previousFocus, onClose) {
  if (undoAction) hideToast()
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  modal.setAttribute('aria-labelledby', 'modalTitle')
  document.querySelector('main').inert = true
  document.querySelector('header').inert = true
  const onKey = event => {
    if (event.key === 'Escape') {
      closeModal()
      return
    }
    if (event.key !== 'Tab') return
    const focusables = [...modal.querySelectorAll('button,input,textarea,select,a[href],[tabindex]:not([tabindex="-1"])')].filter(item => !item.disabled && !item.closest('[hidden]'))
    if (!focusables.length) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }
  const restoreFocus = () => {
    if (modalCleanup) return
    let target = previousFocus?.closest('.dropdown')?.querySelector('summary') ?? previousFocus
    if (!target?.isConnected && previousFocus?.classList.contains('slab')) target = document.querySelectorAll('.slab')[previousFocus.dataset.index]
    if (target?.closest('[hidden]')) target = document.querySelector('#guideBtn')
    if (!target?.isConnected && previousFocus?.classList.contains('item-edit')) target = [...document.querySelectorAll('.item-edit')].find(button => button.getAttribute('aria-label') === previousFocus.getAttribute('aria-label'))
    target?.focus({ preventScroll: true })
  }
  const removeKeydown = () => document.removeEventListener('keydown', onKey)
  modalCleanup = () => {
    removeKeydown()
    onClose?.()
    document.querySelector('main').inert = false
    document.querySelector('header').inert = false
    requestAnimationFrame(restoreFocus)
  }
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) closeModal()
  })
  document.addEventListener('keydown', onKey)
  document.querySelector('#modalRoot').append(backdrop)
  requestAnimationFrame(() => {
    if (!backdrop.isConnected) return
    // Preserve focus if the user already moved to another field before this frame.
    const active = document.activeElement
    if (active !== firstInput && active !== modal && modal.contains(active)) return
    firstInput?.focus({ preventScroll: true })
  })
}

function resetListView() {
  currentFilter = 'all'
  query = ''
  document.querySelector('#searchInput').value = ''
  updateFilters()
}

function updateFilters() {
  document.querySelectorAll('.filter').forEach(button => {
    const selected = button.dataset.filter === currentFilter
    button.classList.toggle('active', selected)
    button.setAttribute('aria-pressed', String(selected))
  })
}

function availableTemplates() {
  const presets = presetTrips.map(base => state.trips.find(trip => trip.id === base.id) ?? base)
  return presets.concat(state.trips.filter(trip => trip.kind === 'template'))
}

function freshTripFromTemplate(template) {
  const tripIds = new Set(state.trips.map(trip => trip.id))
  const itemIds = new Set(state.trips.flatMap(trip => trip.items.map(item => item.id)))
  const trip = cloneTrip(template, { kind: 'trip', resetChecked: true })
  trip.id = uniqueId('trip', tripIds)
  trip.items = trip.items.map(item => ({ ...item, id: uniqueId('item', itemIds) }))
  return trip
}

function clonedTrip(trip) {
  const clone = cloneTrip(trip)
  const tripIds = new Set(state.trips.map(item => item.id))
  const itemIds = new Set(state.trips.flatMap(item => item.items.map(entry => entry.id)))
  clone.id = uniqueId('trip', tripIds)
  clone.items = clone.items.map(item => ({ ...item, id: uniqueId('item', itemIds) }))
  const suffix = '（副本）'
  clone.name = trip.name.length + suffix.length > MAX_STRING_LENGTH ? trip.name.slice(0, MAX_STRING_LENGTH - suffix.length) + suffix : trip.name + suffix
  clone.kind = 'trip'
  clone.preset = false
  clone.archived = false
  return clone
}

function canAddList() {
  if (state.trips.length < MAX_TRIPS) return true
  showToast('最多保存 ' + MAX_TRIPS + ' 份行程或模板，请先删除一份再继续')
  return false
}

function render() {
  const trip = active()
  lastActive.set(trip.sport, trip.id)
  for (const button of document.querySelectorAll('[data-sport]')) button.setAttribute('aria-pressed', String(button.dataset.sport === trip.sport))
  document.querySelector('#editSetupBtn').hidden = trip.sport === 'ski' && !trip.setup
  document.querySelector('#listKind').textContent = trip.archived ? '已归档' : { preset: '场景模板', template: '个人模板', trip: '我的行程' }[trip.kind]
  document.querySelector('#setupSummary').textContent = setupSummary(trip.setup)
  document.querySelector('#tripTitle').textContent = trip.name
  const summary = document.querySelector('#planSummary')
  summary.hidden = trip.kind !== 'trip'
  summary.textContent = trip.plan ? trip.plan.destination + ' · ' + trip.plan.start + ' — ' + trip.plan.end : '设置目的地和日期'
  document.querySelector('#tripDescription').textContent = trip.description
  document.querySelector('#tripDescription').hidden = !trip.description
  renderTabs()
  const notice = document.querySelector('#safetyNotice')
  const safety = trip.optionalBackcountry && trip.backcountry ? [trip.sport === 'ski' && trip.safety, backcountryNotice].filter(Boolean).join(' ') : trip.safety
  notice.hidden = !safety
  document.querySelector('#safetyText').textContent = safety
  const toggle = document.querySelector('#backcountryToggle')
  toggle.hidden = !trip.optionalBackcountry
  document.querySelector('#backcountryInput').checked = !!trip.backcountry
  document.querySelector('#deleteTripBtn').hidden = trip.kind === 'preset'
  document.querySelector('#renameTripBtn').hidden = trip.kind === 'preset'
  const archiveButton = document.querySelector('#archiveTripBtn')
  archiveButton.hidden = trip.kind !== 'trip'
  archiveButton.replaceChildren(icon('folder'), trip.archived ? '恢复归档' : '归档')
  archiveButton.setAttribute('aria-label', trip.archived ? '恢复归档行程' : '归档行程')
  renderList()
  renderStats()
}

function selectTrip(id) {
  if (!commitState({ ...state, activeId: id })) return
  resetListView()
  render()
  showHome()
}

function selectSport(sport) {
  if (active().sport === sport && !active().archived) return
  const saved = state.trips.find(trip => trip.id === lastActive.get(sport) && trip.sport === sport && !trip.archived)
  const trip = saved ?? state.trips.find(trip => trip.sport === sport && !trip.archived)
  if (trip) return selectTrip(trip.id)
  if (!canAddList()) return
  const first = cloneTrip(presetTrips.find(entry => entry.sport === sport))
  if (!commitState({ trips: [...state.trips, first], activeId: first.id })) return
  resetListView()
  render()
  showHome()
}

function renderTabs() {
  const root = document.querySelector('#tripTabs')
  root.replaceChildren()
  const appendGroup = (label, entries) => {
    if (!entries.length) return
    const section = el('section', { class: 'library-section', 'aria-label': label })
    const tabs = el('div', { class: 'tab-list' })
    section.append(el('h3', { class: 'trip-tab-label', text: label }), tabs)
    for (const trip of entries) {
      const selected = trip.id === state.activeId
      const button = el('button', {
        class: 'trip-tab' + (selected ? ' active' : ''),
        type: 'button', 'aria-current': String(selected),
        'aria-label': trip.kind === 'template' ? '模板 ' + trip.name : trip.name
      }, [icon(trip.kind === 'preset' ? trip.icon : trip.kind === 'template' ? 'flag' : 'trip'), el('span', { class: 'tab-name', text: trip.name })])
      if (trip.kind === 'trip') {
        const items = visibleBase(trip)
        const count = items.filter(item => item.checked).length
        button.removeAttribute('aria-label')
        button.append(el('small', { text: count + '/' + items.length }))
      } else if (selected) button.append(icon('check'))
      button.addEventListener('click', () => selectTrip(trip.id))
      tabs.append(button)
    }
    root.append(section)
  }
  appendGroup('我的行程', state.trips.filter(trip => trip.kind === 'trip' && !trip.archived))
  for (const sport of [active().sport, active().sport === 'ski' ? 'snowboard' : 'ski']) {
    appendGroup(sportNames[sport] + '模板', state.trips.filter(trip => trip.kind === 'preset' && trip.sport === sport))
  }
  appendGroup('个人模板', state.trips.filter(trip => trip.kind === 'template'))
  appendGroup('已归档', state.trips.filter(trip => trip.archived))
}

function visibleBase(trip = active()) {
  return trip.items.filter(item => item.category !== '雪崩装备' || !trip.optionalBackcountry || trip.backcountry)
}

function renderStats() {
  const { packed, remaining, required, missing, percent: pct } = packingStats(visibleBase())
  document.querySelector('#packedCount').textContent = packed
  document.querySelector('#unpackedCount').textContent = remaining
  document.querySelector('#essentialCount').textContent = (required - missing) + ' / ' + required
  const essential = document.querySelector('[data-filter="essential"]')
  essential.textContent = required === 0 ? '无必带项' : missing ? '必带缺 ' + missing : '必带已齐'
  essential.setAttribute('aria-label', essential.textContent + '，只看未带的必带装备')
  document.querySelector('#progressText').textContent = pct + '%'
  const bar = document.querySelector('#progressBar')
  bar.style.width = pct + '%'
  bar.parentElement.setAttribute('aria-valuenow', pct)
}

function groupedItems(byBag) {
  const groups = new Map()
  for (const item of visibleBase()) {
    const label = byBag ? item.bag : item.category
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(item)
  }
  return groups
}

function renderDaybars(groups, byBag) {
  const root = document.querySelector('#daybars')
  root.replaceChildren()
  const labels = [...groups.keys()]
  if (!byBag && groups.has('雪崩装备') && active().optionalBackcountry && active().sport === 'snowboard') {
    labels.splice(labels.indexOf('雪崩装备'), 1)
    labels.unshift('雪崩装备')
  }
  const current = labels.find(label => groups.get(label).some(item => !item.checked))
  for (const [index, label] of labels.entries()) {
    const items = groups.get(label)
    const { packed, remaining, missing } = packingStats(items)
    const live = label === current
    const height = Math.max(46, Math.min(144, items.length * 16))
    const slab = el('button', {
      class: 'slab' + (live ? ' live' : remaining ? '' : ' finished'), 'data-hue': groupHues.get(label) ?? 'sky',
      'aria-haspopup': 'dialog', 'data-index': index,
      onclick: () => openDetail(label, labels, byBag)
    })
    const title = el('span', { class: 'slab-title' })
    if (!remaining) title.append(icon('check'))
    title.append(el('span', { text: label }))
    const total = el('span', { class: 'slab-total', text: packed + ' / ' + items.length })
    slab.append(title, total)
    if (live) {
      slab.style.setProperty('--progress', packed / items.length)
      title.append(el('small', { text: '下一件 · ' + items.find(item => !item.checked).name }))
      total.append(el('small', { text: '已带' }))
      const figure = el('span', { class: 'figure' }, [el('strong', { text: remaining }), '件待带'])
      slab.append(el('span', { class: 'slab-foot' }, [figure, el('span', { class: 'go-disc' }, [icon('next')])]))
    } else {
      if (remaining && height >= 60) total.append(el('small', { text: missing ? '必带缺 ' + missing : '必带已齐' }))
      if (remaining && height >= 70) slab.classList.add('tall')
      slab.style.height = (remaining ? height : 46) + 'px'
    }
    root.append(slab)
  }
  if (labels.length && !current) root.prepend(el('p', { class: 'all-packed', text: '全部打包好了，出发吧！' }))
}

function openDetail(label, labels, byBag) {
  closeModal()
  const previousFocus = document.activeElement
  const backdrop = el('div', { class: 'modal-backdrop detail-backdrop' })
  const view = el('section', { id: 'groupDetail', class: 'modal detail' })
  const back = el('button', { id: 'closeDetail', 'aria-label': '返回清单', onclick: closeModal }, [icon('down')])
  const add = el('button', { 'aria-label': '添加到本组', onclick: () => byBag ? openItemModal(null, '未分类', label) : openItemModal(null, label) }, [icon('plus')])
  const count = el('strong')
  const progress = el('span', { 'aria-live': 'polite' })
  const top = el('div', { class: 'detail-top' }, [el('div', { class: 'detail-tools' }, [back, progress, add]),
    el('div', { class: 'poster' }, [count, el('span', { text: '件待带' })])])
  const body = el('div', { class: 'detail-body' })
  const heading = el('h2', { id: 'modalTitle' })
  const list = el('div', { class: 'detail-items' })
  const next = el('button', { class: 'up-next' })
  const showList = el('button', { class: 'ghost-btn', text: '装备明细', onclick: () => { closeModal(); jumpTo('#gearPane') } })
  body.append(heading, list, el('div', { class: 'detail-actions' }, [el('button', { class: 'primary-btn', text: '返回清单', onclick: closeModal }), showList]))
  view.append(top, body, next)
  const draw = () => {
    const groups = groupedItems(byBag)
    const items = groups.get(label)
    view.dataset.hue = groupHues.get(label) ?? 'sky'
    heading.textContent = label
    const updateCount = () => {
      const stats = packingStats(groupedItems(byBag).get(label))
      count.textContent = stats.remaining
      count.dataset.digits = String(stats.remaining).length
      progress.textContent = '已带 ' + stats.packed + ' / ' + items.length + ' 件'
    }
    updateCount()
    list.replaceChildren()
    for (const item of items) {
      const input = el('input', { type: 'checkbox', 'aria-label': '打包 ' + item.name })
      input.checked = item.checked
      input.addEventListener('change', () => {
        if (!setPacked(item.id, input.checked)) {
          input.checked = !input.checked
          return
        }
        render()
        updateCount()
      })
      const row = el('label', {}, [input, el('span', { text: item.name })])
      if (item.essential) row.append(el('small', { text: '必带' }))
      if (item.rent) row.append(el('small', { text: '可租' }))
      list.append(row)
    }
    const index = labels.indexOf(label)
    const upcoming = labels.slice(index + 1).concat(labels.slice(0, index)).find(key => groups.get(key).some(item => !item.checked))
    next.hidden = !upcoming
    if (!upcoming) return
    next.dataset.hue = groupHues.get(upcoming) ?? 'sky'
    next.replaceChildren(el('span', {}, [el('small', { text: '下一组' }), upcoming]), packingStats(groups.get(upcoming)).remaining + ' 件待带', icon('next'))
    next.onclick = () => {
      label = upcoming
      draw()
      view.scrollTop = 0
      back.focus({ preventScroll: true })
    }
  }
  draw()
  backdrop.append(view)
  modalA11y(backdrop, view, back, previousFocus)
}

function renderList() {
  const root = document.querySelector('#checklist')
  root.replaceChildren()
  const byBag = document.querySelector('#groupBy').value === 'bag'
  const groups = groupedItems(byBag)
  renderDaybars(groups, byBag)
  const keyword = query.toLowerCase().replaceAll('雪仗', '雪杖')
  for (const [label, group] of groups) {
    const items = group.filter(item => {
      if (currentFilter === 'done' && !item.checked) return false
      if (currentFilter === 'todo' && item.checked) return false
      if (currentFilter === 'essential' && (item.checked || !item.essential)) return false
      return [item.name, item.category, item.note, item.bag].some(value => value.toLowerCase().replaceAll('雪仗', '雪杖').includes(keyword))
    })
    if (!items.length) continue
    const section = el('section', { class: 'group', 'data-hue': groupHues.get(label) ?? 'sky' })
    const done = group.filter(item => item.checked).length
    const head = el('div', { class: 'group-head' }, [el('h3', { text: label }), el('span', { text: done + ' / ' + group.length })])
    const add = el('button', { type: 'button', class: 'text-btn', 'aria-label': '在' + label + '中添加装备' }, [icon('plus')])
    add.addEventListener('click', () => byBag ? openItemModal(null, '未分类', label) : openItemModal(null, label))
    head.append(add)
    section.append(head)
    items.sort((a, b) => Number(a.checked) - Number(b.checked)).forEach(item => section.append(itemNode(item, byBag)))
    root.append(section)
  }
  if (!root.childElementCount) {
    const text = query ? '没有找到这件装备' : currentFilter === 'essential' ? '没有遗漏的必带装备' : currentFilter === 'done' ? '还没有勾选装备' : currentFilter === 'todo' ? '没有未带的装备' : '清单为空，点击「添加装备」开始整理'
    root.append(el('div', { class: 'empty', text }))
  }
}

function setPacked(id, checked) {
  const next = cloneState()
  next.trips.find(trip => trip.id === state.activeId).items.find(entry => entry.id === id).checked = checked
  return commitState(next)
}

function itemNode(item, byBag) {
  const input = el('input', { type: 'checkbox', 'aria-label': '勾选 ' + item.name })
  input.checked = item.checked
  input.dataset.testid = 'item-check-' + item.id
  input.addEventListener('change', () => {
    if (!setPacked(item.id, input.checked)) {
      input.checked = item.checked
      return
    }
    const hadFocus = document.activeElement === input
    const index = hadFocus ? [...document.querySelectorAll('.item input')].indexOf(input) : -1
    render()
    if (hadFocus) {
      const visible = [...document.querySelectorAll('.item input')]
      const target = visible.find(entry => entry.dataset.testid === input.dataset.testid) ?? visible[index] ?? visible.at(-1) ?? document.querySelector('.filter.active')
      target.focus({ preventScroll: true })
    }
  })
  const title = el('div', { class: 'item-name' })
  title.append(document.createTextNode(item.name))
  if (item.essential) title.append(el('span', { class: 'must', text: '必带' }))
  if (item.rent) title.append(el('span', { class: 'tag', text: '现场可租' }))
  if (byBag) title.append(el('span', { class: 'item-category', text: item.category }))
  const main = el('div', { class: 'item-main' }, [title])
  if (item.note) main.append(el('div', { class: 'item-note', text: item.note }))
  const edit = el('button', { type: 'button', class: 'item-edit', 'aria-label': '编辑 ' + item.name }, [icon('edit')])
  edit.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    openItemModal(item)
  })
  return el('div', { class: 'item' + (item.checked ? ' done' : '') }, [el('label', {}, [input, main]), edit])
}

function hideToast() {
  clearTimeout(toastTimer)
  undoAction = null
  toast.hidden = true
  toast.replaceChildren()
}

function showToast(message, undo = null) {
  hideToast()
  toast.textContent = message
  undoAction = undo
  if (undo) toast.append(el('button', { type: 'button', text: '撤销', onclick: undo }))
  toast.hidden = false
  toastTimer = setTimeout(hideToast, undo ? 9000 : 3000)
}

function commitWithUndo(next, message) {
  const previous = state
  if (!commitState(next)) return false
  showToast(message, () => {
    if (!commitState(previous, '已撤销')) return
    resetListView()
    render()
  })
  return true
}

function setupSummary(setup) {
  if (!setup) return '记录前脚、角度和站距'
  const angle = value => value === null ? '—' : (value > 0 ? '+' : '') + value + '°'
  const parts = []
  if (setup.stance) parts.push(setup.stance === 'regular' ? '左脚在前' : '右脚在前')
  if (setup.frontAngle !== null || setup.rearAngle !== null) parts.push(angle(setup.frontAngle) + ' / ' + angle(setup.rearAngle))
  if (setup.stanceWidth !== null) parts.push(setup.stanceWidth + ' cm')
  return parts.join(' · ')
}

function openSetupModal() {
  closeModal()
  const trip = active()
  const setup = trip.setup
  const backdrop = el('div', { class: 'modal-backdrop' })
  const modal = el('form', { class: 'modal' })
  modal.append(el('h3', { id: 'modalTitle', text: '固定器设置' }), el('label', { for: 'stance', text: '前脚' }))
  const stance = el('select', { id: 'stance' })
  stance.append(new Option('暂不记录', ''), new Option('左脚在前 · Regular', 'regular'), new Option('右脚在前 · Goofy', 'goofy'))
  stance.value = setup?.stance ?? ''
  modal.append(stance)
  const numberField = (key, label, min, max) => {
    const input = el('input', { id: key, type: 'number', min, max, step: 'any', placeholder: '选填' })
    input.value = setup?.[key] ?? ''
    modal.append(el('label', { for: key, text: label }), input)
    return input
  }
  const front = numberField('frontAngle', '前脚角度（°）', -90, 90)
  const rear = numberField('rearAngle', '后脚角度（°）', -90, 90)
  const width = numberField('stanceWidth', '站距（cm）', 0.1, 120)
  modal.append(el('p', { class: 'form-note', text: '按固定器刻度记录正负角度。站距为两侧固定器中心的间距，留空可清除记录。' }))
  modal.append(el('div', { class: 'modal-actions' }, [el('button', { type: 'button', class: 'ghost-btn', text: '取消', onclick: closeModal }), el('button', { type: 'submit', class: 'primary-btn', text: '保存' })]))
  modal.addEventListener('submit', event => {
    event.preventDefault()
    const number = input => input.value === '' ? null : input.valueAsNumber
    const next = cloneState()
    const values = { stance: stance.value, frontAngle: number(front), rearAngle: number(rear), stanceWidth: number(width) }
    next.trips.find(entry => entry.id === trip.id).setup = normalizeSetup(values)
    if (!commitState(next, '固定器设置已保存')) return
    closeModal()
    render()
  })
  backdrop.append(modal)
  modalA11y(backdrop, modal, stance, document.activeElement)
}

function openItemModal(item, defaultCategory = '未分类', defaultBag) {
  closeModal()
  const previousFocus = document.activeElement
  const isNew = !item
  const draft = item ? { ...item } : { name: '', category: defaultCategory, essential: false, note: '', rent: false }
  const backdrop = el('div', { class: 'modal-backdrop' })
  const modal = el('form', { class: 'modal' })
  modal.append(el('h3', { id: 'modalTitle', text: isNew ? '添加装备' : '编辑装备' }))
  const fields = [['名称', 'name', 'text'], ['分类', 'category', 'text'], ['备注', 'note', 'textarea']]
  let firstInput
  fields.forEach(([label, key, type], index) => {
    const id = 'item-' + key
    modal.append(el('label', { text: label, for: id }))
    const input = el(type === 'textarea' ? 'textarea' : 'input', { id, name: key })
    input.value = draft[key] || ''
    if (index === 0) firstInput = input
    modal.append(input)
    if (key === 'category') {
      const bag = el('select', { id: 'item-bag', name: 'bag' })
      for (const label of bags) bag.append(new Option(label, label))
      bag.value = item?.bag ?? defaultBag ?? suggestedBag(defaultCategory, '')
      modal.append(el('label', { text: '收纳位置', for: 'item-bag' }), bag)
    }
  })
  const mustId = 'item-essential'
  const must = el('input', { id: mustId, type: 'checkbox', name: 'essential' })
  must.checked = !!draft.essential
  modal.append(el('label', { class: 'check-line' }, [must, '必带装备']))
  const rentId = 'item-rent'
  const rent = el('input', { id: rentId, type: 'checkbox', name: 'rent' })
  rent.checked = !!draft.rent
  modal.append(el('label', { class: 'check-line' }, [rent, '现场可租']))
  const actions = el('div', { class: 'modal-actions' })
  const cancel = el('button', { type: 'button', class: 'ghost-btn', text: '取消' })
  cancel.addEventListener('click', closeModal)
  if (!isNew) {
    const del = el('button', { type: 'button', class: 'text-btn', text: '删除' })
    del.addEventListener('click', () => {
      if (!confirm('删除这件装备？')) return
      const next = cloneState()
      const nextTrip = next.trips.find(trip => trip.id === state.activeId)
      nextTrip.items = nextTrip.items.filter(entry => entry.id !== item.id)
      if (!commitWithUndo(next, '装备已删除')) return
      closeModal()
      render()
    })
    actions.append(del)
  }
  const ok = el('button', { type: 'submit', class: 'primary-btn', text: '保存' })
  actions.append(cancel, ok)
  modal.append(actions)
  modal.addEventListener('submit', event => {
    event.preventDefault()
    const formData = new FormData(modal)
    const name = String(formData.get('name') || '').trim()
    const category = String(formData.get('category') || '').trim()
    const note = String(formData.get('note') || '').trim()
    if (!name || !category) {
      showToast('名称和分类不能为空')
      return
    }
    if (name.length > MAX_STRING_LENGTH || category.length > MAX_STRING_LENGTH || note.length > MAX_STRING_LENGTH) {
      showToast('输入内容过长')
      return
    }
    if (isNew && active().items.length >= MAX_ITEMS_PER_TRIP) {
      showToast('每份清单最多保存 ' + MAX_ITEMS_PER_TRIP + ' 件装备')
      return
    }
    const next = cloneState()
    const nextTrip = next.trips.find(trip => trip.id === state.activeId)
    const nextItem = isNew ? { id: uniqueId('item', new Set(next.trips.flatMap(trip => trip.items.map(entry => entry.id)))), checked: false } : nextTrip.items.find(entry => entry.id === item.id)
    Object.assign(nextItem, { name, category, note, bag: formData.get('bag'), essential: must.checked, rent: rent.checked })
    if (isNew) nextTrip.items.push(nextItem)
    if (!commitState(next, isNew ? '装备已添加' : '装备已更新')) return
    closeModal()
    render()
    if (isNew && window.innerWidth <= 600) {
      const added = [...document.querySelectorAll('#checklist [data-testid]')]
        .find(input => input.dataset.testid === 'item-check-' + nextItem.id)
      if (added) {
        // Show the newly added item at a consistent position after the keyboard closes.
        const showAdded = () => {
          if (!added.isConnected) return
          const row = added.closest('.item') || added
          const rect = row.getBoundingClientRect()
          window.scrollTo(0, Math.max(0, window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2))
        }
        requestAnimationFrame(() => requestAnimationFrame(showAdded))
        setTimeout(showAdded, 450)
      }
    }
  })
  backdrop.append(modal)
  modalA11y(backdrop, modal, firstInput, previousFocus)
}

function planFields(modal, plan) {
  const destination = el('input', { id: 'destination', maxlength: 100, placeholder: '例如崇礼、白马村' })
  const start = el('input', { id: 'departure', type: 'date' })
  const end = el('input', { id: 'returnDate', type: 'date' })
  destination.value = plan?.destination ?? ''
  start.value = plan?.start ?? ''
  end.value = plan?.end ?? ''
  modal.append(el('label', { for: 'destination', text: '目的地' }), destination,
    el('div', { class: 'dates' }, [el('label', {}, ['出发日期', start]), el('label', {}, ['返程日期', end])]))
  function read() {
    if (!destination.value.trim() && !start.value && !end.value) return undefined
    try {
      return normalizePlan({ destination: destination.value, start: start.value, end: end.value })
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      showToast(error.message)
      return false
    }
  }
  return { destination, start, end, read }
}

function openAdvice() {
  const trip = active()
  if (trip.kind !== 'trip') {
    openTripModal(true)
    return
  }
  closeModal()
  const backdrop = el('div', { class: 'modal-backdrop' })
  const modal = el('form', { class: 'modal advice' })
  modal.append(el('h2', { id: 'modalTitle', text: '打包建议' }), el('p', { class: 'form-note', text: trip.name }))
  const fields = planFields(modal, trip.plan)
  const search = el('button', { type: 'button', class: 'primary-btn', text: '查询天气' })
  const local = el('button', { type: 'button', class: 'ghost-btn', text: '仅按天数' })
  const status = el('p', { role: 'status', class: 'advice-status' })
  const choices = el('div', { class: 'place-options' })
  const results = el('div', { class: 'advice-results' })
  const submit = el('button', { type: 'submit', class: 'primary-btn', text: '保存行程信息' })
  modal.append(el('p', { class: 'form-note' }, ['查询时向 ', el('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noreferrer', text: 'Open-Meteo' }),
    ' 发送地名和所选坐标。日期在本机匹配。预报按当地城镇估算，山顶天气和雪崩风险请另查。']),
    el('div', { class: 'advice-actions' }, [search, local]), choices, status, results,
    el('div', { class: 'modal-actions' }, [el('button', { type: 'button', class: 'ghost-btn', text: '取消', onclick: closeModal }), submit]))
  let controller
  let suggestions = []
  function resetResults() {
    controller?.abort()
    choices.replaceChildren()
    results.replaceChildren()
    status.textContent = ''
    suggestions = []
    submit.textContent = '保存行程信息'
  }
  for (const field of [fields.destination, fields.start, fields.end]) field.addEventListener('input', resetResults)
  function display(plan, weather, message) {
    const days = tripDays(plan.start, plan.end)
    status.textContent = days + ' 天 · ' + message
    results.replaceChildren()
    suggestions = suggestGear(days, weather, trip.items, trip.sport)
    if (!suggestions.length) results.append(el('p', { class: 'form-note', text: '按当前条件，没有需要补充的装备。' }))
    for (const [index, item] of suggestions.entries()) {
      const checkbox = el('input', { type: 'checkbox', name: 'suggestion', value: index, 'aria-label': item.name })
      results.append(el('label', {}, [checkbox, el('span', {}, [item.name, el('small', { text: item.note })])]))
    }
    submit.textContent = '保存行程信息'
  }
  results.addEventListener('change', () => {
    const count = results.querySelectorAll(':checked').length
    submit.textContent = count ? '确认添加 ' + count + ' 件' : '保存行程信息'
  })
  async function lookup(plan, place) {
    resetResults()
    const request = new AbortController()
    controller = request
    const { signal } = request
    const timeout = setTimeout(() => request.abort('timeout'), 10000)
    status.textContent = place ? '正在获取当地预报…' : '正在查找目的地…'
    try {
      if (!place) {
        const places = await findPlaces(plan.destination, signal)
        if (signal.aborted) return
        if (!places.length) {
          display(plan, null, '没找到这个地点，请试试附近城镇。当前仅按天数建议。')
          return
        }
        if (places.length > 1) {
          status.textContent = '找到多个同名地点，请选择目的地。'
          for (const option of places) {
            choices.append(el('button', { type: 'button', text: option.label, onclick: () => lookup(plan, option) }))
          }
          return
        }
        place = places[0]
      }
      const weather = await forecast(place, plan.start, plan.end, signal)
      if (signal.aborted) return
      const report = weather ? '最低 ' + weather.minTemp + '°C，单日降雪最多 ' + weather.snowfall + ' cm，最大风速 ' + weather.wind + ' km/h。'
        : '未来 16 天的预报未覆盖完整行程，仅按天数建议。'
      display(plan, weather, place.label + '。' + report)
    } catch (error) {
      if (controller !== request || (signal.aborted && signal.reason !== 'timeout')) return
      console.warn('天气查询未完成', error)
      display(plan, null, '天气暂不可用，仅按天数建议。可稍后重试。')
    } finally {
      clearTimeout(timeout)
    }
  }
  function getAdvice(online) {
    const plan = fields.read()
    if (plan === false) return
    if (!plan) {
      resetResults()
      status.textContent = '请先填写目的地和往返日期。'
      return
    }
    if (online && navigator.onLine) return lookup(plan)
    resetResults()
    display(plan, null, online ? '当前离线，仅按天数建议。' : '仅按天数建议，未查询天气。')
  }
  search.onclick = () => getAdvice(true)
  local.onclick = () => getAdvice(false)
  modal.addEventListener('submit', event => {
    event.preventDefault()
    const plan = fields.read()
    if (plan === false) return
    const selected = [...results.querySelectorAll(':checked')].map(box => suggestions[Number(box.value)])
    if (trip.items.length + selected.length > MAX_ITEMS_PER_TRIP) {
      showToast('每份清单最多保存 ' + MAX_ITEMS_PER_TRIP + ' 件装备')
      return
    }
    const next = cloneState()
    const target = next.trips.find(entry => entry.id === trip.id)
    target.plan = plan
    const ids = new Set(next.trips.flatMap(entry => entry.items.map(item => item.id)))
    for (const item of selected) {
      target.items.push({ ...item, id: uniqueId('item', ids), checked: false, essential: false, rent: false, bag: suggestedBag(item.category, item.name) })
    }
    if (!commitWithUndo(next, selected.length ? '已添加 ' + selected.length + ' 件装备' : '行程信息已保存')) return
    closeModal()
    resetListView()
    render()
    showHome()
  })
  backdrop.append(modal)
  modalA11y(backdrop, modal, fields.destination, document.activeElement, resetResults)
}

function openTripModal(withAdvice = false) {
  closeModal()
  const previousFocus = document.activeElement
  const backdrop = el('div', { class: 'modal-backdrop' })
  const modal = el('form', { class: 'modal' })
  const templates = availableTemplates()
  modal.append(el('h3', { id: 'modalTitle', text: '新建行程' }), el('label', { text: '行程模板', for: 'trip-template' }))
  const template = el('select', { id: 'trip-template', name: 'template' })
  const current = active()
  for (const sport of [current.sport, current.sport === 'ski' ? 'snowboard' : 'ski']) {
    const group = el('optgroup', { label: sportNames[sport] })
    for (const source of templates.filter(entry => entry.sport === sport)) {
      group.append(el('option', { value: source.id, text: source.kind === 'template' ? '模板 · ' + source.name : source.name }))
    }
    template.append(group)
  }
  template.value = current.kind === 'trip' ? templates.find(item => item.sport === current.sport).id : current.id
  modal.append(template, el('label', { text: '行程名称', for: 'trip-name' }))
  const input = el('input', { id: 'trip-name', name: 'name', required: 'true', placeholder: '例如：周末北海道' })
  modal.append(input, el('label', { text: '行程说明（可选）', for: 'trip-description' }))
  const note = el('textarea', { id: 'trip-description', name: 'description', placeholder: '留空则使用模板说明' })
  modal.append(note, el('p', { class: 'form-note', text: withAdvice ? '先新建一份独立行程，再查看建议。模板里的装备不受影响。' : '沿用模板装备，从零开始勾选。目的地和日期选填，可稍后在「建议」中设置。' }))
  const fields = planFields(modal)
  const actions = el('div', { class: 'modal-actions' })
  const cancel = el('button', { type: 'button', class: 'ghost-btn', text: '取消' })
  cancel.addEventListener('click', closeModal)
  const ok = el('button', { type: 'submit', class: 'primary-btn', text: withAdvice ? '创建并查看建议' : '创建' })
  actions.append(cancel, ok)
  modal.append(actions)
  modal.addEventListener('submit', event => {
    event.preventDefault()
    const name = input.value.trim()
    const description = note.value.trim()
    const base = templates.find(source => source.id === template.value)
    if (!base || !name || name.length > MAX_STRING_LENGTH || description.length > MAX_STRING_LENGTH) {
      showToast('请填写有效的行程信息')
      return
    }
    if (!canAddList()) return
    const plan = fields.read()
    if (plan === false) return
    const trip = freshTripFromTemplate(base)
    trip.plan = plan
    trip.name = name
    trip.description = description || base.description
    const next = cloneState()
    next.trips.push(trip)
    next.activeId = trip.id
    if (!commitState(next, '已从模板创建行程')) return
    resetListView()
    closeModal()
    render()
    showHome()
    if (withAdvice) {
      hideToast()
      openAdvice()
    }
  })
  backdrop.append(modal)
  modalA11y(backdrop, modal, input, previousFocus)
}

function openRenameModal() {
  const trip = active()
  if (trip.kind === 'preset') return
  closeModal()
  const previousFocus = document.activeElement
  const backdrop = el('div', { class: 'modal-backdrop' })
  const modal = el('form', { class: 'modal' })
  modal.append(el('h3', { id: 'modalTitle', text: trip.kind === 'template' ? '重命名模板' : '重命名行程' }))
  modal.append(el('label', { text: '名称', for: 'trip-name' }))
  const input = el('input', { id: 'trip-name', name: 'name', required: 'true' })
  input.value = trip.name
  modal.append(input)
  const actions = el('div', { class: 'modal-actions' })
  const cancel = el('button', { type: 'button', class: 'ghost-btn', text: '取消' })
  cancel.addEventListener('click', closeModal)
  const ok = el('button', { type: 'submit', class: 'primary-btn', text: '保存' })
  actions.append(cancel, ok)
  modal.append(actions)
  modal.addEventListener('submit', event => {
    event.preventDefault()
    const name = input.value.trim()
    if (!name || name.length > MAX_STRING_LENGTH) {
      showToast('请填写有效的名称')
      return
    }
    const next = cloneState()
    next.trips.find(entry => entry.id === trip.id).name = name
    if (!commitState(next, trip.kind === 'template' ? '模板已重命名' : '行程已重命名')) return
    closeModal()
    render()
  })
  backdrop.append(modal)
  modalA11y(backdrop, modal, input, previousFocus)
}

function openTemplateModal() {
  const source = active()
  if (!canAddList()) return
  closeModal()
  const previousFocus = document.activeElement
  const backdrop = el('div', { class: 'modal-backdrop' })
  const modal = el('form', { class: 'modal' })
  modal.append(el('h3', { id: 'modalTitle', text: '另存为模板' }))
  modal.append(el('label', { text: '模板名称', for: 'template-name' }))
  const input = el('input', { id: 'template-name', name: 'name', required: 'true', placeholder: '例如：我的新疆野雪清单' })
  modal.append(input)
  const actions = el('div', { class: 'modal-actions' })
  const cancel = el('button', { type: 'button', class: 'ghost-btn', text: '取消' })
  cancel.addEventListener('click', closeModal)
  const ok = el('button', { type: 'submit', class: 'primary-btn', text: '保存模板' })
  actions.append(cancel, ok)
  modal.append(actions)
  modal.addEventListener('submit', event => {
    event.preventDefault()
    const name = input.value.trim()
    if (!name || name.length > MAX_STRING_LENGTH) {
      showToast('请填写有效的模板名称')
      return
    }
    const template = cloneTrip(source, { kind: 'template', resetChecked: true })
    template.id = uniqueId('template', new Set(state.trips.map(trip => trip.id)))
    const itemIds = new Set(state.trips.flatMap(trip => trip.items.map(item => item.id)))
    template.items = template.items.map(item => ({ ...item, id: uniqueId('item', itemIds) }))
    template.name = name
    const next = cloneState()
    next.trips.push(template)
    next.activeId = template.id
    if (!commitState(next)) return
    resetListView()
    closeModal()
    render()
    showToast('模板已保存')
  })
  backdrop.append(modal)
  modalA11y(backdrop, modal, input, previousFocus)
}

function deleteActiveTrip() {
  const trip = active()
  if (!trip || trip.kind === 'preset') return
  if (!confirm((trip.kind === 'template' ? '删除模板' : '删除行程') + '“' + trip.name + '”？')) return
  const next = cloneState()
  next.trips = next.trips.filter(entry => entry.id !== trip.id)
  if (!next.trips.length) next.trips = defaultState().trips
  next.activeId = (next.trips.find(entry => entry.sport === trip.sport && !entry.archived) ?? next.trips[0]).id
  if (!commitWithUndo(next, trip.kind === 'template' ? '模板已删除' : '行程已删除')) return
  resetListView()
  render()
}

function toggleArchiveActiveTrip() {
  const trip = active()
  if (!trip || trip.kind !== 'trip') return
  const archived = !trip.archived
  const next = cloneState()
  const nextTrip = next.trips.find(entry => entry.id === trip.id)
  nextTrip.archived = archived
  if (archived) {
    const fallback = next.trips.find(entry => entry.sport === trip.sport && !entry.archived) ?? next.trips.find(entry => !entry.archived)
    if (fallback) next.activeId = fallback.id
  }
  if (!commitState(next)) return
  resetListView()
  render()
  showToast(archived ? '行程已归档' : '行程已恢复')
}

function dismissGuide() {
  document.querySelector('#guidePrompt').hidden = true
  try {
    localStorage.setItem(GUIDE_KEY, 'done')
  } catch (error) {
    console.warn('新手引导偏好未保存', error)
    showToast('引导已关闭，本次未能记住偏好')
  }
}

function openGuide() {
  closeModal()
  const steps = [
    ['先选双板或单板', '在页首切换板型，再点「新建行程」选场景。每次出发都有独立进度。直接勾选模板只会改变模板的进度。'],
    ['点色块，逐件打包', '色块越高，装备越多。点进去勾选，黑线会随进度移动。「装备明细」里还能按包查看、筛选必带和编辑装备。'],
    ['出发前再核对一次', '在「建议」填目的地和日期，选中想补的装备后确认添加。清单保存在这台设备，换机前记得导出备份。旧清单可用「备份」里的「追加行程」带进来。']
  ]
  const backdrop = el('div', { class: 'modal-backdrop' })
  const modal = el('section', { class: 'modal guide' })
  const count = el('p', { class: 'form-note' })
  const title = el('h2', { id: 'modalTitle' })
  const copy = el('p')
  const back = el('button', { class: 'ghost-btn' })
  const forward = el('button', { class: 'primary-btn' })
  let index = 0
  function step() {
    count.textContent = '新手引导 · ' + (index + 1) + ' / ' + steps.length
    title.textContent = steps[index][0]
    copy.textContent = steps[index][1]
    back.textContent = index ? '上一步' : '跳过'
    forward.textContent = index === steps.length - 1 ? '完成' : '下一步'
  }
  function finish() {
    closeModal()
    dismissGuide()
  }
  back.onclick = () => {
    if (!index) return finish()
    index--
    step()
  }
  forward.onclick = () => {
    if (++index === steps.length) return finish()
    step()
  }
  step()
  modal.append(el('div', { 'aria-live': 'polite' }, [count, title, copy]), el('div', { class: 'modal-actions' }, [back, forward]))
  backdrop.append(modal)
  modalA11y(backdrop, modal, forward, document.activeElement)
}

function jumpTo(selector) {
  const section = document.querySelector(selector)
  section.focus({ preventScroll: true })
  section.scrollIntoView({ block: 'start' })
}

function showHome() {
  document.documentElement.scrollTop = 0
}

function highlightSection() {
  const library = document.querySelector('#tripLibrary').getBoundingClientRect()
  const showingLibrary = library.top <= innerHeight * .45 && library.bottom >= innerHeight * .45
  document.querySelector('#homeBtn').setAttribute('aria-current', showingLibrary ? 'false' : 'page')
  document.querySelector('#libraryBtn').setAttribute('aria-current', showingLibrary ? 'page' : 'false')
}

if (!storageBlocked) {
  try {
    document.querySelector('#guidePrompt').hidden = localStorage.getItem(GUIDE_KEY) === 'done'
  } catch (error) {
    console.warn('无法读取引导偏好', error)
  }
}
window.addEventListener('scroll', highlightSection, { passive: true })
document.querySelector('#homeBtn').addEventListener('click', showHome)
document.querySelector('#libraryBtn').addEventListener('click', () => jumpTo('#tripLibrary'))
document.querySelector('#adviceBtn').addEventListener('click', openAdvice)
document.querySelector('#planSummary').addEventListener('click', openAdvice)
document.querySelector('#quickAdd').addEventListener('click', () => openItemModal())
document.querySelector('#startGuide').addEventListener('click', openGuide)
document.querySelector('#guideBtn').addEventListener('click', openGuide)
document.querySelector('#skipGuide').addEventListener('click', dismissGuide)

document.querySelector('#addItemBtn').addEventListener('click', () => openItemModal())
document.querySelector('#groupBy').addEventListener('change', renderList)
document.querySelector('#editSetupBtn').addEventListener('click', openSetupModal)
for (const button of document.querySelectorAll('[data-sport]')) {
  button.addEventListener('click', () => selectSport(button.dataset.sport))
}
const importInput = document.querySelector('#importInput')
for (const id of ['importBtn', 'appendBtn']) {
  document.getElementById(id).addEventListener('click', () => {
    importInput.dataset.mode = id === 'appendBtn' ? 'append' : 'restore'
    importInput.click()
  })
}
for (const menu of document.querySelectorAll('.dropdown')) {
  document.addEventListener('click', event => {
    if (!menu.contains(event.target) || event.target.closest('button')) menu.open = false
  })
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      menu.open = false
      menu.querySelector('summary').focus()
    }
  })
}

document.querySelector('#addTripBtn').addEventListener('click', () => openTripModal())
document.querySelector('#newFromLibrary').addEventListener('click', () => openTripModal())
document.querySelector('#deleteTripBtn').addEventListener('click', deleteActiveTrip)
document.querySelector('#archiveTripBtn').addEventListener('click', toggleArchiveActiveTrip)
document.querySelector('#renameTripBtn').addEventListener('click', openRenameModal)
document.querySelector('#saveTemplateBtn').addEventListener('click', openTemplateModal)
document.querySelector('#cloneTripBtn').addEventListener('click', () => {
  if (!canAddList()) return
  const trip = clonedTrip(active())
  const next = cloneState()
  next.trips.push(trip)
  next.activeId = trip.id
  if (!commitState(next)) return
  resetListView()
  render()
  showToast('当前行程已克隆')
})
document.querySelector('#searchInput').addEventListener('input', event => {
  query = event.target.value.trim()
  renderList()
})
document.querySelectorAll('.filter').forEach(button => button.addEventListener('click', () => {
  currentFilter = button.dataset.filter
  updateFilters()
  renderList()
}))
document.querySelector('#resetBtn').addEventListener('click', () => {
  if (!confirm('确定清空当前清单的所有勾选吗？')) return
  const next = cloneState()
  next.trips.find(trip => trip.id === state.activeId).items.forEach(item => { item.checked = false })
  if (!commitWithUndo(next, '已重置本次勾选')) return
  render()
})
document.querySelector('#backcountryInput').addEventListener('change', event => {
  const next = cloneState()
  next.trips.find(trip => trip.id === state.activeId).backcountry = event.target.checked
  if (!commitState(next)) {
    render()
    return
  }
  render()
})
document.querySelector('#restoreBtn').addEventListener('click', () => {
  const sport = active().sport
  if (!confirm('恢复' + sportNames[sport] + '场景模板？仅清空该板型预设的改动和勾选，其他模板和行程会保留。')) return
  const next = { trips: [...defaultState().trips.filter(trip => trip.sport === sport), ...state.trips.filter(trip => !trip.preset || trip.sport !== sport)], activeId: state.activeId }
  if (next.trips.length > MAX_PERSISTED_TRIPS) {
    showToast('清单数量过多，无法恢复全部预设')
    return
  }
  if (!commitWithUndo(next, '已恢复' + sportNames[sport] + '场景模板')) return
  resetListView()
  render()
})

function localDateStamp(date = new Date()) {
  const pad = value => String(value).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
}

function downloadData(raw, name) {
  const blob = new Blob([raw], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name + '-' + localDateStamp() + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

document.querySelector('#reloadBtn').addEventListener('click', () => location.reload())
document.querySelector('#downloadOriginal').addEventListener('click', () => downloadData(storedSnapshot, 'snowboard-original'))
document.querySelector('#startOver').addEventListener('click', () => {
  if (!confirm('重建会覆盖本机无法读取的清单。请先下载原始数据。确认继续吗？')) return
  if (!commitState(defaultState(), '清单已重建', true)) return
  resetListView()
  render()
})
document.querySelector('#exportBtn').addEventListener('click', () => {
  if (!document.querySelector('#downloadOriginal').hidden && storageBlocked) {
    downloadData(storedSnapshot, 'snowboard-original')
    return
  }
  downloadData(JSON.stringify({ version: APP_VERSION, exportedAt: new Date().toISOString(), ...state }, null, 2), 'snowboard-checklist')
  showToast('备份已导出')
})
importInput.addEventListener('change', async event => {
  const file = event.target.files[0]
  if (!file) return
  let append = event.target.dataset.mode === 'append'
  event.target.value = ''
  if (file.size > 16 * 1024 * 1024) {
    showToast('导入失败，文件不能超过 16 MB')
    return
  }
  let next
  try {
    const data = JSON.parse(await file.text())
    if (data?.version !== undefined && ![APP_VERSION, 'v1.4.0', 'v1.3.0', 'v1.2.0', 'v1.1.0', 'v1.0.0'].includes(data.version)) {
      showToast('导入失败，备份版本不受支持')
      return
    }
    append ||= data?.mode === 'append'
    next = normalizeState(data, append ? 'append' : 'restore')
  } catch (error) {
    console.warn('无法读取清单备份', error)
    showToast('导入失败，备份格式不正确，现有数据未改变')
    return
  }
  if (append) {
    const entries = next.trips.filter(trip => !trip.preset)
    if (!entries.length) return showToast('备份中没有可追加的行程或个人模板')
    if (entries.length + state.trips.length > MAX_TRIPS) return showToast('追加后将超过 ' + MAX_TRIPS + ' 份，未修改本机清单')
    if (!confirm('追加 ' + entries.length + ' 份行程或个人模板？现有清单会保留。')) return
    const tripIds = new Set(state.trips.map(trip => trip.id))
    const itemIds = new Set(state.trips.flatMap(trip => trip.items.map(item => item.id)))
    const selected = entries.find(trip => trip.id === next.activeId) ?? entries[0]
    for (const trip of entries) {
      trip.id = uniqueId(trip.kind, tripIds)
      for (const item of trip.items) item.id = uniqueId('item', itemIds)
    }
    if (!commitWithUndo({ trips: [...state.trips, ...entries], activeId: selected.id }, '已追加 ' + entries.length + ' 份清单')) return
  } else {
    if (!confirm('导入会替换本机的所有行程、模板与勾选进度。请先导出需要保留的清单。确定继续吗？')) return
    if (!commitState(next, '备份导入成功', true)) return
    lastActive.clear()
  }
  resetListView()
  render()
  showHome()
})
document.querySelector('#checklist').addEventListener('contextmenu', event => {
  const row = event.target.closest('.item')
  if (!row) return
  event.preventDefault()
  const input = row.querySelector('input')
  const item = active().items.find(entry => entry.id === input.dataset.testid.replace('item-check-', ''))
  if (item && active().kind !== 'preset') openItemModal(item)
})

render()

const entryUrl = new URL(location.href)
const requestedSport = entryUrl.searchParams.get('sport')
const requestedPreset = entryUrl.searchParams.get('preset')
if (presetsById.has(requestedPreset) && state.trips.some(trip => trip.id === requestedPreset)) {
  selectTrip(requestedPreset)
} else if (['ski', 'snowboard'].includes(requestedSport)) {
  selectSport(requestedSport)
}
if (requestedPreset || requestedSport) {
  entryUrl.searchParams.delete('preset')
  entryUrl.searchParams.delete('sport')
  history.replaceState(null, '', entryUrl)
}

function updateNetworkStatus() {
  document.querySelector('#offlineBadge').hidden = navigator.onLine
}
window.addEventListener('online', updateNetworkStatus)
window.addEventListener('offline', updateNetworkStatus)
updateNetworkStatus()

if (import.meta.env?.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  const status = document.querySelector('#offlineStatus')
  const worker = new URL('./sw.js', location.href)
  worker.searchParams.set('app', document.querySelector('meta[name="offline-version"]').content)
  const service = navigator.serviceWorker
  const update = () => {
    status.textContent = service.controller?.scriptURL === worker.href ? '离线清单已就绪' : '正在更新离线清单…'
  }
  status.hidden = false
  update()
  service.addEventListener('controllerchange', update)
  service.register(worker.href, { updateViaCache: 'none' }).then(registration => {
    update()
    const installing = registration.installing
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'redundant' && service.controller?.scriptURL !== worker.href) {
        status.textContent = '离线更新未完成，请联网后重新加载。'
      }
    })
  }).catch(error => {
    console.warn('离线资源注册失败', error)
    if (service.controller?.scriptURL !== worker.href) status.textContent = '离线资源暂不可用，请联网后重新加载。'
  })
}

// 语音与拍照助手：只通过这里读写当前清单，保存与撤销沿用现有逻辑。
mountAssistant({
  getTrip: () => active(),
  getItems: () => visibleBase(),
  snapshotBefore: () => cloneState(),
  apply(changes, message) {
    const next = cloneState()
    const trip = next.trips.find(entry => entry.id === state.activeId)
    for (const change of changes) {
      const item = trip.items.find(entry => entry.id === change.id)
      if (item) item.checked = change.checked === true
    }
    if (!commitWithUndo(next, message)) return false
    render()
    return true
  },
  restore(previous) {
    if (!commitState(previous, '已撤销助手操作')) return false
    resetListView()
    render()
    return true
  },
  addItem(name) {
    const trip = active()
    if (trip.items.length >= MAX_ITEMS_PER_TRIP) { showToast('装备数量已达上限'); return false }
    const next = cloneState()
    const target = next.trips.find(entry => entry.id === state.activeId)
    const id = uniqueId('item', new Set(next.trips.flatMap(entry => entry.items.map(item => item.id))))
    target.items.push({ id, category: '未分类', name, note: '', essential: false, rent: false, checked: false, bag: suggestedBag('未分类', name) })
    if (!commitWithUndo(next, '装备已添加')) return false
    render()
    return true
  }
})


// iOS WKWebView may not resize its visual viewport when the keyboard opens.
// The native shell reports the covered height; browsers report it through visualViewport.
let nativeKeyboardHeight = 0
let nativeKeyboardTop = null
function syncKeyboardInset() {
  const vv = window.visualViewport
  const root = document.documentElement
  let offset = 0
  let inset = 0
  if (vv) {
    offset = Math.max(0, Math.round(vv.offsetTop))
    inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
  }
  if (nativeKeyboardHeight > 0) {
    const nativeInset = Math.max(0, Math.round(window.innerHeight - (window.innerWidth ? nativeKeyboardTop : 0)))
    inset = Math.max(inset, nativeInset)
  }
  const open = inset > 0 || nativeKeyboardHeight > 0
  root.style.setProperty('--keyboard-inset', inset + 'px')
  root.style.setProperty('--keyboard-offset', (open ? offset : 0) + 'px')
  if (open) root.dataset.keyboard = 'open'
  else delete root.dataset.keyboard
}
window.addEventListener('snowpack:keyboard', event => {
  const detail = event.detail || {}
  nativeKeyboardHeight = Number(detail.height) || 0
  // Native overlap is expressed as a fraction of the web view, independent of CSS zoom.
  nativeKeyboardTop = window.innerHeight * (1 - (Number(detail.fraction) || 0))
  syncKeyboardInset()
  requestAnimationFrame(syncKeyboardInset)
  setTimeout(syncKeyboardInset, 350)
})
window.addEventListener('resize', syncKeyboardInset)
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncKeyboardInset)
  window.visualViewport.addEventListener('scroll', syncKeyboardInset)
  syncKeyboardInset()
}
document.addEventListener('click', event => {
  if (event.target.closest?.('#addItemBtn, #quickAdd')) requestAnimationFrame(syncKeyboardInset)
})
