import { presetTrips, backcountryNotice } from './presets.js'
import { bags, suggestedBag, packingStats } from './packing.js'

const APP_VERSION = 'v1.4.0'
const STORAGE_KEY = 'snowboard-checklist:v1'
const MAX_STRING_LENGTH = 500
const presetsById = new Map(presetTrips.map(trip => [trip.id, trip]))
const defaultId = presetTrips[0].id
const defaultItemOwners = new Map(presetTrips.flatMap(trip => trip.items.map(item => [item.id, trip.id])))

const MAX_TRIPS = 100
const MAX_PERSISTED_TRIPS = 1000
const MAX_ITEMS_PER_TRIP = 1000
const TRIP_KINDS = new Set(['preset', 'trip', 'template'])
const groupIcon = new Map([['单板装备', 'board'], ['护具与雪镜', 'shield'], ['滑雪穿搭', 'shirt'], ['雪场随身', 'pass'], ['行李与证件', 'trip'], ['雪崩装备', 'trees']])
let storedSnapshot
let storageBlocked = false
let state = loadState()
let currentFilter = 'all'
let query = ''
let toastTimer
let undoAction = null
let modalCleanup = null

function cloneTrip(trip, options = {}) {
  const kind = options.kind ?? trip.kind
  const resetChecked = options.resetChecked === true
  return {
    ...trip,
    kind,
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

function normalizeTrip(raw) {
  if (!raw || !isString(raw.id) || !isString(raw.name) || !Array.isArray(raw.items) || raw.items.length > MAX_ITEMS_PER_TRIP) throw Error('trip')
  const preset = presetsById.get(raw.id)
  const legacyMulti = raw.id === 'multi'
  if (raw.kind !== undefined && !TRIP_KINDS.has(raw.kind)) throw Error('kind')
  const kind = preset ? 'preset' : (raw.kind === 'template' || raw.template === true ? 'template' : 'trip')
  for (const key of ['description', 'safety']) if (typeof raw[key] !== 'undefined' && !isOptionalString(raw[key])) throw Error(key)
  for (const key of ['preset', 'backcountry', 'supportsBackcountry', 'optionalBackcountry', 'archived']) if (typeof raw[key] !== 'undefined' && typeof raw[key] !== 'boolean') throw Error(key)
  const items = raw.items.map(item => {
    if (!item || !isString(item.id) || !isString(item.category) || !isString(item.name) || typeof item.checked !== 'boolean') throw Error('item')
    if (typeof item.note !== 'undefined' && !isOptionalString(item.note)) throw Error('note')
    for (const key of ['essential', 'rent']) if (typeof item[key] !== 'undefined' && typeof item[key] !== 'boolean') throw Error(key)
    if (item.bag !== undefined && !bags.includes(item.bag)) throw Error('bag')
    return { id: item.id, category: item.category, name: item.name, note: item.note || '', essential: item.essential === true, rent: item.rent === true, checked: item.checked, bag: item.bag ?? suggestedBag(item.category, item.name) }
  })
  return {
    id: raw.id,
    name: raw.name,
    description: raw.description || '',
    safety: raw.safety || '',
    kind,
    preset: kind === 'preset',
    archived: kind === 'trip' && raw.archived === true,
    icon: preset?.icon,
    setup: normalizeSetup(raw.setup),
    backcountry: raw.id === 'sb-powder' || raw.id === 'powder' || (legacyMulti && raw.optionalBackcountry === false) || (raw.backcountry ?? legacyMulti),
    optionalBackcountry: preset ? preset.optionalBackcountry : legacyMulti || raw.optionalBackcountry === true,
    items
  }
}

function normalizeState(data, includeMissingPresets = false) {
  if (!data || !Array.isArray(data.trips) || !data.trips.length || data.trips.length > MAX_PERSISTED_TRIPS) throw Error('state')
  const tripIds = new Set()
  const itemIds = new Set()
  const trips = data.trips.map(raw => {
    const trip = normalizeTrip(raw)
    if (tripIds.has(trip.id)) throw Error('trip id')
    tripIds.add(trip.id)
    trip.items.forEach(item => {
      if (itemIds.has(item.id) || (defaultItemOwners.has(item.id) && defaultItemOwners.get(item.id) !== trip.id)) throw Error('item id')
      itemIds.add(item.id)
    })
    return trip
  })
  if (typeof data.activeId !== 'undefined' && (!isString(data.activeId) || !tripIds.has(data.activeId))) throw Error('active')
  if (includeMissingPresets) {
    for (const preset of presetTrips) {
      if (!tripIds.has(preset.id)) trips.push(cloneTrip(preset))
    }
    if (trips.length > MAX_PERSISTED_TRIPS) throw Error('too many lists')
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

function modalA11y(backdrop, modal, firstInput, previousFocus) {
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
    const focusables = [...modal.querySelectorAll('button,input,textarea,select,[tabindex]:not([tabindex="-1"])')].filter(item => !item.disabled && !item.hidden)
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
    let target = previousFocus?.closest('.dropdown')?.querySelector('summary') ?? previousFocus
    if (!target?.isConnected && previousFocus?.classList.contains('add-all-btn')) target = document.querySelector('.add-all-btn')
    if (!target?.isConnected && previousFocus?.classList.contains('item-edit')) target = [...document.querySelectorAll('.item-edit')].find(button => button.getAttribute('aria-label') === previousFocus.getAttribute('aria-label'))
    target?.focus()
  }
  const removeKeydown = () => document.removeEventListener('keydown', onKey)
  modalCleanup = () => {
    removeKeydown()
    document.querySelector('main').inert = false
    document.querySelector('header').inert = false
    requestAnimationFrame(restoreFocus)
  }
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) closeModal()
  })
  document.addEventListener('keydown', onKey)
  document.querySelector('#modalRoot').append(backdrop)
  requestAnimationFrame(() => firstInput?.focus())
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
  document.querySelector('#listKind').textContent = trip.archived ? '已归档' : { preset: '场景模板', template: '个人模板', trip: '我的行程' }[trip.kind]
  document.querySelector('#setupSummary').textContent = setupSummary(trip.setup)
  document.querySelector('#tripTitle').textContent = trip.name
  document.querySelector('.hero-card').classList.toggle('custom', trip.kind !== 'preset')
  document.querySelector('#tripDescription').textContent = trip.description
  document.querySelector('#tripDescription').hidden = !trip.description
  renderTabs()
  const notice = document.querySelector('#safetyNotice')
  const safety = trip.optionalBackcountry && trip.backcountry ? backcountryNotice : trip.safety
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
        button.append(el('small', { text: count + '/' + items.length }))
      } else if (selected) button.append(icon('check'))
      button.addEventListener('click', () => {
        if (!commitState({ ...state, activeId: trip.id })) return
        resetListView()
        render()
      })
      tabs.append(button)
    }
    root.append(section)
    const selected = tabs.querySelector('.active')
    if (selected) tabs.scrollLeft = selected.offsetLeft
  }
  appendGroup('我的行程', state.trips.filter(trip => trip.kind === 'trip' && !trip.archived))
  appendGroup('场景模板', state.trips.filter(trip => trip.kind === 'preset'))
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

function renderList() {
  const root = document.querySelector('#checklist')
  root.replaceChildren()
  const byBag = document.querySelector('#groupBy').value === 'bag'
  const groups = new Map()
  for (const item of visibleBase()) {
    const label = byBag ? item.bag : item.category
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(item)
  }
  const keyword = query.toLowerCase()
  for (const [label, group] of groups) {
    const items = group.filter(item => {
      if (currentFilter === 'done' && !item.checked) return false
      if (currentFilter === 'todo' && item.checked) return false
      if (currentFilter === 'essential' && (item.checked || !item.essential)) return false
      return [item.name, item.category, item.note, item.bag].some(value => value.toLowerCase().includes(keyword))
    })
    if (!items.length) continue
    const section = el('section', { class: 'group' })
    const done = group.filter(item => item.checked).length
    const head = el('div', { class: 'group-head' }, [icon(byBag ? 'trip' : groupIcon.get(label) ?? 'list'), el('h3', { text: label }), el('span', { text: done + ' / ' + group.length })])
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

function itemNode(item, byBag) {
  const input = el('input', { type: 'checkbox', 'aria-label': '勾选 ' + item.name })
  input.checked = item.checked
  input.dataset.testid = 'item-check-' + item.id
  input.addEventListener('change', () => {
    const next = cloneState()
    next.trips.find(trip => trip.id === state.activeId).items.find(entry => entry.id === item.id).checked = input.checked
    if (!commitState(next)) {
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
  const toast = document.querySelector('#toast')
  if (toast) {
    toast.hidden = true
    toast.classList.remove('show')
    toast.replaceChildren()
  }
}

function showToast(message, undo = null) {
  const toast = document.querySelector('#toast')
  if (!toast) return
  hideToast()
  toast.textContent = message
  undoAction = undo
  if (undo) toast.append(el('button', { type: 'button', text: '撤销', onclick: undo }))
  toast.hidden = false
  toast.classList.add('show')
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
  })
  backdrop.append(modal)
  modalA11y(backdrop, modal, firstInput, previousFocus)
}

function openTripModal() {
  closeModal()
  const previousFocus = document.activeElement
  const backdrop = el('div', { class: 'modal-backdrop' })
  const modal = el('form', { class: 'modal' })
  const templates = availableTemplates()
  modal.append(el('h3', { id: 'modalTitle', text: '新建行程' }), el('label', { text: '行程模板', for: 'trip-template' }))
  const template = el('select', { id: 'trip-template', name: 'template' })
  templates.forEach(source => template.append(el('option', { value: source.id, text: source.kind === 'template' ? '模板 · ' + source.name : source.name })))
  const current = active()
  template.value = current.kind === 'trip' ? defaultId : current.id
  modal.append(template, el('label', { text: '行程名称', for: 'trip-name' }))
  const input = el('input', { id: 'trip-name', name: 'name', required: 'true', placeholder: '例如：周末北海道' })
  modal.append(input, el('label', { text: '行程说明（可选）', for: 'trip-description' }))
  const note = el('textarea', { id: 'trip-description', name: 'description', placeholder: '留空则使用模板说明' })
  modal.append(note, el('p', { class: 'form-note', text: '沿用模板的装备和固定器设置，勾选进度从零开始。' }))
  const actions = el('div', { class: 'modal-actions' })
  const cancel = el('button', { type: 'button', class: 'ghost-btn', text: '取消' })
  cancel.addEventListener('click', closeModal)
  const ok = el('button', { type: 'submit', class: 'primary-btn', text: '创建' })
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
    const trip = freshTripFromTemplate(base)
    trip.name = name
    trip.description = description || base.description
    const next = cloneState()
    next.trips.push(trip)
    next.activeId = trip.id
    if (!commitState(next, '已从模板创建行程')) return
    resetListView()
    closeModal()
    render()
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
  next.activeId = next.trips[0].id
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
    const fallback = next.trips.find(entry => entry.id !== trip.id && (entry.kind !== 'trip' || !entry.archived))
    if (fallback) next.activeId = fallback.id
  }
  if (!commitState(next)) return
  resetListView()
  render()
  showToast(archived ? '行程已归档' : '行程已恢复')
}

document.querySelector('#addItemBtn').addEventListener('click', () => openItemModal())
document.querySelector('#groupBy').addEventListener('change', renderList)
document.querySelector('#editSetupBtn').addEventListener('click', openSetupModal)
document.querySelector('#importBtn').addEventListener('click', () => document.querySelector('#importInput').click())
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

document.querySelector('#addTripBtn').addEventListener('click', openTripModal)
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
  if (!confirm('恢复全部单板场景模板？模板内的改动和勾选将清空，个人模板和行程会保留。')) return
  const next = { trips: [...defaultState().trips, ...state.trips.filter(trip => trip.kind !== 'preset')], activeId: state.activeId }
  if (next.trips.length > MAX_PERSISTED_TRIPS) {
    showToast('清单数量过多，无法恢复全部预设')
    return
  }
  if (!commitWithUndo(next, '已恢复单板场景模板')) return
  resetListView()
  render()
})

function downloadData(raw, name) {
  const blob = new Blob([raw], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name + '-' + Date.now() + '.json'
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
document.querySelector('#importInput').addEventListener('change', async event => {
  const file = event.target.files[0]
  if (!file) return
  event.target.value = ''
  if (file.size > 16 * 1024 * 1024) {
    showToast('导入失败，文件不能超过 16 MB')
    return
  }
  let next
  try {
    const data = JSON.parse(await file.text())
    if (data?.version !== undefined && ![APP_VERSION, 'v1.3.0', 'v1.2.0', 'v1.1.0', 'v1.0.0'].includes(data.version)) {
      showToast('导入失败，备份版本不受支持')
      return
    }
    next = normalizeState(data, true)
  } catch (error) {
    console.warn('无法读取清单备份', error)
    showToast('导入失败，备份格式不正确，现有数据未改变')
    return
  }
  if (!confirm('导入会替换本机的所有行程、模板与勾选进度。请先导出需要保留的清单。确定继续吗？')) return
  if (!commitState(next, '备份导入成功', true)) return
  resetListView()
  render()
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

function updateNetworkStatus() {
  document.querySelector('#offlineBadge').hidden = navigator.onLine
}
window.addEventListener('online', updateNetworkStatus)
window.addEventListener('offline', updateNetworkStatus)
updateNetworkStatus()

if (import.meta.env?.PROD && 'serviceWorker' in navigator) {
  const status = document.querySelector('#offlineStatus')
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      status.hidden = false
      status.textContent = '离线清单已就绪'
    })
    .catch(error => {
      console.warn('离线资源注册失败', error)
      status.hidden = false
      status.textContent = '离线资源暂不可用，请联网后重新加载。'
    })
}
