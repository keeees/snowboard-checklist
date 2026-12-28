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

/** @typedef {{id: string, name: string, icon: string, description: string, optionalBackcountry?: boolean, backcountry?: boolean, safety?: string, items: Gear[]}} Scene */
/** @type {Scene[]} */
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

/** @type {Scene[]} */
const skiScenes = [
  {
    id: 'ski-powder', name: '道外深粉野雪', icon: 'trees',
    description: '出发前逐项确认，和同伴一起安全进山。', safety: '结伴出行，出发前查阅雪崩预报，并与同伴完成信标互检。',
    backcountry: true, optionalBackcountry: false,
    items: [
      ['核心雪具', '雪板 / 固定器', true],
      ['核心雪具', '雪鞋', true],
      ['核心雪具', '雪仗', true],
      ['核心雪具', '止滑皮', true],
      ['核心雪具', '冰爪'],
      ['保暖分层', '排汗内层', true],
      ['保暖分层', '保暖中层', true],
      ['保暖分层', '防水外层雪服雪裤', true],
      ['保暖分层', '备用保暖层', true],
      ['护具防护', '头盔', true],
      ['护具防护', '雪镜', true, '准备备用镜片'],
      ['护具防护', '保暖手套', true],
      ['雪崩装备', '雪崩信标', true, '检查电池电量；出发前与同伴互检'],
      ['雪崩装备', '探杆', true],
      ['雪崩装备', '雪铲', true],
      ['雪崩装备', '气囊包', true, '确认气瓶与扳机'],
      ['雪崩装备', '急救包', true],
      ['雪崩装备', '头灯', true],
      ['雪崩装备', '对讲机', true],
      ['电子设备', '手机及充电宝', true, '充电宝随身携带，严禁托运'],
      ['证件保险', '身份证 / 护照与保险凭证', true],
      ['洗护药品', '防晒霜、润唇膏与常用药品', true],
      ['补给', '高能补给', true],
      ['补给', '保温水', true]
    ]
  },
  {
    id: 'ski-resort', name: '道内雪场一日滑行', icon: 'mountain',
    description: '轻装出发，把时间留给雪道和练习。', safety: '确认雪场开放信息与天气，注意补水和防晒。',
    backcountry: false, optionalBackcountry: false,
    items: [
      ['核心雪具', '雪板 / 固定器', true],
      ['核心雪具', '雪鞋', true],
      ['核心雪具', '雪仗'],
      ['雪场必备', '雪票 / 雪卡', true],
      ['保暖分层', '排汗内层', true],
      ['保暖分层', '保暖中层'],
      ['保暖分层', '防水外层雪服雪裤', true],
      ['护具防护', '雪镜', true],
      ['护具防护', '备用镜片'],
      ['护具防护', '头盔', true],
      ['护具防护', '滑雪手套', true],
      ['电子设备', '手机及充电宝', true, '充电宝随身携带，严禁托运'],
      ['随身物品', '暖宝宝'],
      ['洗护药品', '防晒霜与润唇膏', true],
      ['随身物品', '手机防寒贴'],
      ['补给', '水与能量棒']
    ]
  },
  {
    id: 'ski-multi', name: '远途多日滑雪', icon: 'trip',
    description: '长途旅行的装备与行李，一次整理妥当。', safety: '出发前确认交通、保险和雪场预订信息。',
    backcountry: true, optionalBackcountry: true,
    items: [
      ['证件保险', '身份证 / 护照', true],
      ['证件保险', '旅行保险凭证', true],
      ['核心雪具', '雪板 / 固定器', true],
      ['核心雪具', '雪鞋与雪仗', true],
      ['行李装备', '板包', true],
      ['行李装备', '烘鞋器'],
      ['维护工具', '修刃打蜡工具'],
      ['保暖分层', '排汗内层', true],
      ['保暖分层', '保暖中层', true],
      ['保暖分层', '防水外层雪服雪裤', true],
      ['护具防护', '头盔与雪镜', true],
      ['衣物', '备用内层 / 雪袜', true],
      ['旅行用品', '转换插头', true],
      ['电子设备', '手机', true],
      ['电子设备', '充电宝', true, '随身携带，严禁托运'],
      ['洗护药品', '洗护用品与常用药品', true],
      ['补给', '旅行补给'],
      ['雪崩装备', '雪崩信标', true, '检查电池电量；出发前与同伴互检'],
      ['雪崩装备', '探杆', true],
      ['雪崩装备', '雪铲', true],
      ['雪崩装备', '对讲机', true],
      ['雪崩装备', '急救包', true],
      ['雪崩装备', '备用保暖层', true]
    ]
  },
  {
    id: 'ski-indoor', name: '室内雪场 / 轻装练习', icon: 'snow',
    description: '轻便收纳，专注动作与基础练习。', safety: '室内也要做好热身，按场馆规则滑行。',
    backcountry: false, optionalBackcountry: false,
    items: [
      ['防水穿戴', '防水外套与雪裤', true],
      ['防水穿戴', '手套与雪袜', true],
      ['护具防护', '头盔与护具', true],
      ['换洗衣物', '换洗衣物'],
      ['核心雪具', '雪板 / 固定器', false, '现场可租', true],
      ['核心雪具', '雪鞋', false, '现场可租', true],
      ['核心雪具', '雪仗', false, '现场可租', true],
      ['随身物品', '水杯'],
      ['随身物品', '润唇膏']
    ]
  },
  {
    id: 'ski-xinjiang', name: '新疆滑雪', icon: 'mountain',
    description: '从雪崩安全到个人用品，按七个分类准备新疆滑雪行李。',
    safety: backcountryNotice, backcountry: true,
    items: [
      ['雪崩安全', '雪崩信标', true, '出发前检查电量，与同伴互检'],
      ['雪崩安全', '雪崩探杆', true],
      ['雪崩安全', '雪崩铲', true],
      ['雪崩安全', '雪崩气囊背包'],
      ['滑雪装备', '雪板', true],
      ['滑雪装备', '雪鞋', true],
      ['滑雪装备', '头盔', true],
      ['滑雪装备', '雪镜', true],
      ['滑雪装备', '雪杖（双板适用）', false, '粉雪大雪道；单板可不带'],
      ['滑雪装备', '雪板维修工具', false, '螺丝刀、备用螺丝、胶'],
      ['滑雪装备', '双板止滑带'],
      ['滑雪装备', '雪镜内近视蝴蝶镜片'],
      ['滑雪装备', '滑雪背包'],
      ['滑雪装备', '雪板锁'],
      ['滑雪装备', '雪蜡'],
      ['滑雪装备', '装雪鞋的大袋子'],
      ['滑雪装备', '双板雪鞋加热器'],
      ['服装', '防水滑雪手套', true, '厚滑雪手套'],
      ['服装', '防水滑雪外套', true],
      ['服装', '防水滑雪裤', true],
      ['服装', '排汗保暖内衣裤', true],
      ['服装', '保暖中层', true],
      ['服装', '滑雪袜', true, '3 双'],
      ['服装', '护脸面罩或脖套'],
      ['服装', '备用手套', false, '1 双'],
      ['服装', '薄滑雪手套内胆'],
      ['服装', '护甲'],
      ['服装', '小头巾'],
      ['服装', '滑雪头套', false, '与小头巾各带一件'],
      ['服装', '小毛线帽'],
      ['服装', '睡裤'],
      ['服装', '速干内衣'],
      ['安全与应急', '急救包', true],
      ['安全与应急', '备用电池', true],
      ['安全与应急', '小头灯'],
      ['安全与应急', '对讲机'],
      ['安全与应急', '应急保温毯'],
      ['补给', '饮水', true],
      ['补给', '高能量食品', true],
      ['安全与通信', '手机及离线地图', true, '充满电、下载地图并保存紧急联系方式'],
      ['安全与通信', '充电宝'],
      ['个人用品', '防晒霜', false, '高倍防晒，雪地注意补涂'],
      ['个人用品', '润唇膏'],
      ['个人用品', '暖宝宝'],
      ['个人用品', '牙线'],
      ['个人用品', '身份证'],
      ['个人用品', '润肤露']
    ]
  }
]

/** @param {Scene} scene @param {'ski' | 'snowboard'} sport */
function makePreset(scene, sport) {
  const gear = sport === 'snowboard' && scene.optionalBackcountry ? [...scene.items, ...rescue] : scene.items
  return {
    id: scene.id, name: scene.name, description: scene.description, kind: 'preset', preset: true, sport,
    icon: scene.icon, safety: scene.safety ?? '', archived: false,
    backcountry: scene.backcountry ?? scene.id === 'sb-powder', optionalBackcountry: !!scene.optionalBackcountry,
    items: gear.map(([category, name, essential = false, note = '', rent = false], index) => ({
      id: scene.id + '-' + index, category, name, essential, note, rent, checked: false, bag: suggestedBag(category, name)
    }))
  }
}

export const presetTrips = scenes.map(scene => makePreset(scene, 'snowboard'))
export const skiPresets = skiScenes.map(scene => makePreset(scene, 'ski'))
