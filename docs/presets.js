import { suggestedBag } from './packing.js'

const board = '单板装备'
const layers = '滑雪穿搭'
const protection = '护具与雪镜'
const pocket = '雪场随身'
const travel = '行李与证件'

/** @typedef {[string, string, (boolean)?, (string)?, (boolean)?]} Gear */
/** @type {Gear[]} */
const setup = [
  [board, '单板雪板', true, '检查板刃和板底'],
  [board, '单板固定器', true, '检查安装螺丝、绑带和棘轮扣'],
  [board, '单板雪鞋', true, '试一下鞋带或旋钮能否锁紧'],
  [board, '便携螺丝刀与备用螺丝'],
  [board, '防滑垫', false, '单脚滑行时给后脚留个落点']
]
/** @type {Gear[]} */
const guards = [
  [protection, '头盔', true], [protection, '雪镜', true],
  [protection, '护臀裤'], [protection, '护腕与护膝']
]
/** @type {Gear[]} */
const clothing = [
  [layers, '防水雪服与雪裤', true], [layers, '排汗内层与保暖中层', true],
  [layers, '防水手套', true], [layers, '滑雪袜和备用袜', true], [layers, '面罩或脖套']
]
/** @type {Gear[]} */
const onHill = [
  [pocket, '雪卡 / 雪票', true], [pocket, '手机与充电宝', true],
  [pocket, '防晒霜与润唇膏'], [pocket, '水和能量棒']
]
/** @type {Gear[]} */
const luggage = [[travel, '单板包与板刃保护套', true], [travel, '换洗衣物与洗漱包'], [travel, '烘鞋器']]
/** @type {Gear[]} */
const rescue = [
  ['雪崩装备', '雪崩信标', true, '贴身佩戴，检查电量，出发前和同伴互检收发功能'],
  ['雪崩装备', '探杆', true], ['雪崩装备', '雪铲', true],
  ['雪崩装备', '急救包与应急保温毯', true], ['雪崩装备', '离线地图与应急通信设备', true],
  ['雪崩装备', '头灯与备用电池', true], ['雪崩装备', '雪崩气囊背包', false, '使用前检查触发系统']
]

export const backcountryNotice = '先查当地雪崩预报和路线限制。与受过救援训练的同伴结伴，出发前互检信标。装备齐全不能替代地形判断和救援训练。'

/** @type {{id: string, name: string, icon: string, description: string, optionalBackcountry?: boolean, safety?: string, items: Gear[]}[]} */
const scenes = [
  {
    id: 'sb-resort', name: '多日道内滑雪', icon: 'mountain',
    description: '连滑几天，记得多带一双干爽的雪袜。', optionalBackcountry: true,
    items: [...setup, ...guards, ...clothing, ...onHill, [travel, '身份证与住宿预订', true], ...luggage]
  },
  {
    id: 'sb-powder', name: '野雪滑行', icon: 'trees',
    description: '在雪场外滑行，先和同伴核对救援装备。', safety: backcountryNotice,
    items: [...rescue, ...setup, [board, '分离板止滑皮和转换套件', false, '使用分离板登行时携带，出发前试装'],
      ...guards, ...clothing, [layers, '备用保暖层', true], [pocket, '保温水和应急食物', true], [pocket, '手机与充电宝', true]]
  },
  {
    id: 'sb-abroad', name: '出国滑雪', icon: 'plane',
    description: '出发前核对入境要求和航司的单板托运额度。', optionalBackcountry: true,
    items: [[travel, '护照与入境材料', true], [travel, '涵盖滑雪的旅行保险', true], [travel, '机票、接驳和住宿凭证', true],
      [travel, '雪具托运预订', true], [travel, '转换插头与境外通信卡'], ...luggage, ...setup, ...guards, ...clothing, ...onHill]
  },
  {
    id: 'sb-day', name: '雪场当天随身', icon: 'pass',
    description: '板包留在雪具厅，出门前再查一遍口袋。',
    items: [...onHill, [pocket, '身份证与支付卡', true], [pocket, '储物柜钥匙', true], [pocket, '雪镜布与备用镜片'],
      [pocket, '暖贴'], [pocket, '单板锁'], [pocket, '便携固定器工具']]
  },
  {
    id: 'sb-indoor', name: '室内练习', icon: 'snow',
    description: '轻装练习，提前确认场馆的租赁和护具要求。',
    items: [[board, '单板雪板', true, '确认租赁板长度和板宽', true], [board, '单板固定器', true, '请雪具厅按你的前脚和角度调整', true],
      [board, '单板雪鞋', true, '试穿时确认脚跟不会抬起', true], ...guards, [layers, '防水外套和雪裤', true, '', true],
      [layers, '手套与滑雪袜', true], [layers, '换洗衣物'], [pocket, '入场码', true], [pocket, '水杯']]
  }
]

export const presetTrips = scenes.map(scene => ({
  id: scene.id, name: scene.name, description: scene.description, kind: 'preset', preset: true,
  icon: scene.icon, safety: scene.safety ?? '', archived: false,
  backcountry: scene.id === 'sb-powder', optionalBackcountry: !!scene.optionalBackcountry,
  items: (scene.optionalBackcountry ? [...scene.items, ...rescue] : scene.items)
    .map(([category, name, essential = false, note = '', rent = false], index) => ({
      id: scene.id + '-' + index, category, name, essential, note, rent, checked: false, bag: suggestedBag(category, name)
    }))
}))
