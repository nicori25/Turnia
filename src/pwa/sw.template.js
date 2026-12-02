const BASE = __TURNIA_BASE__
const PREFIX = `turnia:${BASE}:`
const CACHE = PREFIX + __TURNIA_VERSION__
const FILES = __TURNIA_FILES__
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then(async (cache) => {
    await cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))
  }))
})
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = (await caches.keys()).filter((k) => k.startsWith(PREFIX))
    const previous = keys.filter((k) => k !== CACHE).slice(-1)
    await Promise.all(keys.filter((k) => k !== CACHE && !previous.includes(k)).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})
self.addEventListener('message', (event) => { if (event.data?.type === 'SKIP_WAITING') self.skipWaiting() })
self.addEventListener('fetch', (event) => {
  const request = event.request, url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try { const response = await fetch(request); if (response.ok) return response; throw new Error('offline') }
      catch { return (await (await caches.open(CACHE)).match(BASE)) || Response.error() }
    })()); return
  }
  if (!url.pathname.startsWith(BASE + 'assets/') && !url.pathname.startsWith(BASE + 'icons/')) return
  event.respondWith((async () => {
    const cached = await caches.match(request)
    if (cached) return cached
    const response = await fetch(request)
    if (response.ok) { const cache = await caches.open(CACHE); await cache.put(request,response.clone()) }
    return response
  })())
})
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data?.json() || {} } catch {}
  event.waitUntil(self.registration.showNotification(data.title || 'Turnia', {
    body: data.body || 'Tenés novedades sobre tus turnos.',
    icon: BASE + 'icons/icon-192.png', badge: BASE + 'icons/badge-96.png',
    tag: typeof data.notificationId === 'string' ? data.notificationId : 'turnia-aviso',
    data: { url: BASE + '#/mis-turnos', notificationId: data.notificationId },
  }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(BASE + '#/mis-turnos', self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const client = windows.find((c) => new URL(c.url).origin === self.location.origin && new URL(c.url).pathname.startsWith(BASE))
    if (client) { await client.navigate(target); return client.focus() }
    return self.clients.openWindow(target)
  })())
})
