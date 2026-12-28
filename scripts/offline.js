const scope = self.registration.scope
const prefix = 'snowpack:' + scope + ':'
const cacheName = prefix + version
const assets = new Set(files.map(path => new URL(path, scope).href))
const index = new URL('index.html', scope).href

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll([...assets].map(url => new Request(url, { cache: 'reload' })))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName)
    await Promise.all(old.map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  url.search = ''
  if (url.href === scope || url.href === index) {
    event.respondWith(fetch(request).catch(() => caches.match(index, { cacheName })))
  } else if (assets.has(request.url)) {
    event.respondWith(caches.match(request.url, { cacheName }).then(hit => hit || fetch(request)))
  }
})
