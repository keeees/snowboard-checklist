import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, relative } from 'node:path'

const mobile = fileURLToPath(new URL('..', import.meta.url))
const dist = resolve(mobile, '../../dist')
const config = JSON.parse(await readFile(resolve(mobile, 'capacitor.config.json'), 'utf8'))
assert.equal(resolve(mobile, config.webDir), dist)
assert.equal(config.server.url, undefined, 'Native app must load bundled assets')
assert.equal(config.server.hostname, 'localhost', 'Keep localStorage origin stable')

async function checkAssets(source, target) {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = resolve(source, entry.name)
    const to = resolve(target, entry.name)
    if (entry.isDirectory()) await checkAssets(from, to)
    else assert.deepEqual(await readFile(to), await readFile(from), 'Stale native asset: ' + relative(dist, from))
  }
}

for (const target of ['ios/App/App/public', 'android/app/src/main/assets/public']) {
  await checkAssets(dist, resolve(mobile, target))
}
const plugins = JSON.parse(await readFile(resolve(mobile, 'android/app/src/main/assets/capacitor.plugins.json'), 'utf8'))
assert(plugins.some(plugin => plugin.pkg === '@capacitor/camera'), 'Camera plugin missing from native sync')
const plist = await readFile(resolve(mobile, 'ios/App/App/Info.plist'), 'utf8')
assert(plist.includes('NSCameraUsageDescription'))
assert(plist.includes('NSAllowsLocalNetworking'))
const manifest = await readFile(resolve(mobile, 'android/app/src/main/AndroidManifest.xml'), 'utf8')
assert(manifest.includes('@xml/network_security_config'))
console.log('Native web assets match dist; camera and loopback configuration present.')
