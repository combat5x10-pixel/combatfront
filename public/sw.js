const CACHE_PREFIX = 'combat-sector-shell-'
const CACHE_VERSION = 'dev' // __COMBAT_CACHE_VERSION__
const CACHE = `${CACHE_PREFIX}${CACHE_VERSION}`
const MEDIA_CACHE = 'combat-sector-media-v1'
const MEDIA_LIMIT = 64
const PRECACHE = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png'] // __COMBAT_PRECACHE__
const LEGACY_CACHES = new Set(['combat-sector-v1', 'combat-shell-v2'])

function validAssetResponse(pathname, response) {
  if (!response.ok) return false
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (/\.js$/.test(pathname)) return /^(?:text|application)\/(?:javascript|ecmascript)$/.test(type)
  if (/\.css$/.test(pathname)) return type === 'text/css'
  return true
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    // All executable chunks/CSS belong to the versioned shell. Large maps and
    // fonts are fetched separately when used and cannot block shell activation.
    for (let i = 0; i < PRECACHE.length; i += 4) {
      const batch = await Promise.all(PRECACHE.slice(i, i + 4).map(async path => {
        // A previous deployment may have returned cacheable HTML for a missing
        // chunk. Bypass that HTTP entry before accepting the new offline shell.
        const response = await fetch(path, { cache: 'reload' })
        if (!validAssetResponse(path, response)) throw new Error('Invalid offline asset: ' + path)
        return { path, response }
      }))
      await Promise.all(batch.map(({ path, response }) => cache.put(path, response)))
    }
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys
        .filter(key => (key.startsWith(CACHE_PREFIX) || LEGACY_CACHES.has(key)) && key !== CACHE)
        .map(key => caches.delete(key)),
    )),
  )
})

async function rememberMedia(request, response) {
  const cache = await caches.open(MEDIA_CACHE)
  await cache.put(request, response)
  const keys = await cache.keys()
  for (const key of keys.slice(0, Math.max(0, keys.length - MEDIA_LIMIT))) await cache.delete(key)
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)

  // Authentication, API and Firebase requests never enter asset caches.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/__/auth')) return

  if (event.request.mode === 'navigate') {
    event.respondWith(
      // The installed HTML belongs to this exact shell version. A network
      // navigation can already be a newer deployment whose chunks have not
      // finished installing; never replace the pinned offline entry with it.
      fetch(event.request)
        .catch(() => caches.open(CACHE).then(async cache => (
          (await cache.match('/index.html')) || cache.match('/')
        ))),
    )
    return
  }

  // Vite asset URLs are content-hashed, including maps and fonts. Preserve
  // reusable media across shell releases; cap entries instead of growing forever.
  if (url.pathname.startsWith('/assets/')) {
    const shell = /\.(?:js|css)$/.test(url.pathname)
    event.respondWith((async () => {
        const cache = await caches.open(shell ? CACHE : MEDIA_CACHE)
        const cached = await cache.match(event.request)
        if (cached && (!shell || validAssetResponse(url.pathname, cached))) return cached
        if (cached) await cache.delete(event.request)
        const response = await fetch(event.request, shell ? { cache: 'reload' } : undefined)
        if (shell && !validAssetResponse(url.pathname, response)) throw new Error('Invalid executable asset: ' + url.pathname)
        if (response.ok) {
          const copy = response.clone()
          event.waitUntil(shell
            ? caches.open(CACHE).then(cache => cache.put(event.request, copy))
            : rememberMedia(event.request, copy))
        }
        return response
    })())
    return
  }

  if (PRECACHE.includes(url.pathname)) {
    event.respondWith(
      caches.open(CACHE).then(cache => cache.match(event.request)).then(cached => cached || fetch(event.request)),
    )
  }
})
