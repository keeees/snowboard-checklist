export const bags = ['单板包', '双板包', '行李箱', '随身包', '贴身携带', '雪场背包', '未分包']

/** @param {string} category @param {string} name */
export function suggestedBag(category, name) {
  if (name === '雪崩信标') return '贴身携带'
  if (category === '滑雪装备') return ['头盔', '雪镜', '雪镜内近视蝴蝶镜片'].includes(name) ? '随身包' : '双板包'
  if (['核心雪具', '维护工具'].includes(category) || name === '板包') return '双板包'
  if (['雪场必备', '证件保险', '随身物品', '电子设备', '补给', '安全与通信'].includes(category)) return '随身包'
  if (['防水穿戴', '行李装备', '洗护药品', '保暖分层', '护具防护', '衣物', '换洗衣物', '旅行用品'].includes(category)) return '行李箱'
  if (category === '单板装备' || name === '单板包与板刃保护套') return '单板包'
  if (['雪崩装备', '雪崩安全', '安全与应急'].includes(category)) return '雪场背包'
  if (category === '雪场随身' || /身份证|护照|保险|预订|凭证/.test(name)) return '随身包'
  if (['滑雪穿搭', '护具与雪镜', '行李与证件', '服装', '个人用品'].includes(category)) return '行李箱'
  return '未分包'
}

/** @param {{ checked: boolean, essential: boolean }[]} items */
export function packingStats(items) {
  const packed = items.filter(item => item.checked).length
  const required = items.filter(item => item.essential)
  const missing = required.filter(item => !item.checked).length
  const percent = items.length ? Math.floor(100 * packed / items.length) : 0
  return { packed, remaining: items.length - packed, required: required.length, missing, percent }
}
