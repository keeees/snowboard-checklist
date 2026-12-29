// Photo-recognition hit rate on a fixed set of 10 labelled images, through the proxy's /v1/vision endpoint.
// Default provider is mock, which matches the uploaded file name and never reads pixels (documented MVP limit).
// A hit = the expected item id is among the returned detections.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { startServers, round, today, repoRoot } from './common.mjs'

export async function measurePhoto() {
  const dir = repoRoot + '/scripts/metrics/photo-set'
  const labels = JSON.parse(readFileSync(dir + '/labels.json', 'utf8'))
  const servers = await startServers({ proxy: true })
  const results = []
  let provider = null
  try {
    for (const entry of labels.images) {
      const image = readFileSync(dir + '/' + entry.file).toString('base64')
      const response = await fetch(servers.proxyURL + '/v1/vision', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost' },
        body: JSON.stringify({ image, mime: 'image/png', filename: entry.file, items: labels.items })
      })
      const body = await response.json()
      provider = body.provider || provider
      const ids = (body.detections || []).map(d => d.id)
      results.push({ file: entry.file, expected: entry.itemId, detected: ids, hit: ids.includes(entry.itemId), status: response.status })
    }
  } finally {
    await servers.stop()
  }
  const hits = results.filter(r => r.hit).length
  return {
    metric: 'photo_recognition_hit_rate',
    value: round(hits / results.length),
    unit: 'share of 10 labelled images',
    provider: provider || 'mock',
    images: results.length,
    hits,
    note: 'Mock vision matches file-name tokens only and does not read image content; files are named neutrally, so this is the honest baseline for pixel recognition.',
    results,
    date: today()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await measurePhoto(), null, 2))
}
