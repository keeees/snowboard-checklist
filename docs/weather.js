/** @param {string} date */
function midnight(date) {
  const time = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date || date.startsWith('0000')) {
    throw new RangeError('请填写有效的出发和返程日期')
  }
  return time
}

/** @param {string} start @param {string} end */
export function tripDays(start, end) {
  const days = (midnight(end) - midnight(start)) / 86400000 + 1
  if (days < 1) throw new RangeError('返程日期不能早于出发日期')
  return days
}

/** @param {{destination: string, start: string, end: string}} plan */
export function normalizePlan(plan) {
  const { destination, start, end } = plan
  if (typeof destination !== 'string' || !destination.trim() || destination.length > 100) {
    throw new RangeError('请填写目的地，最多 100 字')
  }
  tripDays(start, end)
  return { destination: destination.trim(), start, end }
}

/** @typedef {{minTemp: number, snowfall: number, wind: number}} Weather */
/** @param {number} days @param {Weather | null} weather @param {{name: string}[]} items @param {string} sport */
export function suggestGear(days, weather, items, sport = 'snowboard') {
  const suggestions = []
  const clothing = sport === 'ski' ? '保暖分层' : '滑雪穿搭'
  if (days >= 3) suggestions.push({ category: clothing, name: '备用排汗内层', note: days + ' 天行程，带一套干爽内层轮换。' })
  if (weather) {
    if (weather.minTemp <= -10) suggestions.push({ category: sport === 'ski' ? '随身物品' : '雪场随身', name: '暖贴', note: '预计最低 ' + weather.minTemp + '°C，等缆车时可放进口袋保暖。' })
    if (weather.snowfall >= 5) suggestions.push({ category: sport === 'ski' ? '护具防护' : '护具与雪镜', name: '低光雪镜片', note: '预计单日降雪最多 ' + weather.snowfall + ' cm，雪天备一片高透光镜片。' })
    if (weather.wind >= 35) suggestions.push({ category: clothing, name: '防风面罩', note: '预计最大风速 ' + weather.wind + ' km/h，注意脸颊和颈部防风。' })
  }
  const existing = new Set(items.map(item => item.name.trim()))
  if (existing.has('暖宝宝')) existing.add('暖贴')
  return suggestions.filter(item => !existing.has(item.name))
}

/** @param {string} url @param {URLSearchParams} params @param {AbortSignal} signal */
async function request(url, params, signal) {
  const response = await fetch(url + '?' + params, { signal, referrerPolicy: 'no-referrer', credentials: 'omit' })
  if (!response.ok) throw new Error('Open-Meteo HTTP ' + response.status)
  return response.json()
}

/** @param {string} destination @param {AbortSignal} signal */
export async function findPlaces(destination, signal) {
  const params = new URLSearchParams({ name: destination, count: '5', language: 'zh', format: 'json' })
  const data = await request('https://geocoding-api.open-meteo.com/v1/search', params, signal)
  if (data.results === undefined) return []
  if (!Array.isArray(data.results)) throw new Error('地点格式异常')
  const places = []
  for (const { name, admin1, admin2, country, latitude, longitude } of data.results) {
    if (typeof name !== 'string' || !name.trim() || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) || Math.abs(longitude) > 180) throw new Error('地点坐标异常')
    const label = [...new Set([name, admin2, admin1, country].filter(value => typeof value === 'string' && value))].join(' · ')
    places.push({ label, latitude, longitude })
  }
  return places
}

/** @param {{latitude: number, longitude: number}} place @param {string} start @param {string} end @param {AbortSignal} signal */
export async function forecast(place, start, end, signal) {
  const params = new URLSearchParams({
    latitude: String(place.latitude), longitude: String(place.longitude), timezone: 'auto', forecast_days: '16',
    daily: 'temperature_2m_min,snowfall_sum,wind_speed_10m_max'
  })
  const { daily } = await request('https://api.open-meteo.com/v1/forecast', params, signal)
  const { time, temperature_2m_min: temps, snowfall_sum: snow, wind_speed_10m_max: wind } = daily
  if (![time, temps, snow, wind].every(Array.isArray) || !time.length) throw new Error('天气数据格式异常')
  const first = time.indexOf(start)
  const count = tripDays(start, end)
  if (first < 0 || first + count > time.length) return null
  const values = [temps, snow, wind].map(series => series.slice(first, first + count))
  for (let day = 0; day < count; day++) {
    if (tripDays(start, time[first + day]) !== day + 1 || !values.every(series => Number.isFinite(series[day])) ||
        values[1][day] < 0 || values[2][day] < 0) throw new Error('行程内预报不完整')
  }
  return { minTemp: Math.min(...values[0]), snowfall: Math.max(...values[1]), wind: Math.max(...values[2]) }
}
