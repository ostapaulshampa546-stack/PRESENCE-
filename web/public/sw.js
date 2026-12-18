// SMART PRESENCE : service worker minimal pour ouvrir l'application sans réseau.
// - Pages : réseau d'abord, copie locale de l'application si le réseau manque.
// - Fichiers /assets/ (noms versionnés) : copie locale d'abord.
// Les appels à Supabase (autre domaine) ne sont jamais interceptés ni mis en cache.
const CACHE = 'sp-app-v1'
const SHELL = '/index.html'

// Récupère index.html et tous les fichiers qu'il charge, y compris les modules chargés à la demande
// (ex. lecteur de QR par caméra), pour que tout fonctionne hors-ligne dès la première visite.
async function precache() {
  const cache = await caches.open(CACHE)
  const res = await fetch(SHELL, { cache: 'no-store' })
  if (!res.ok) return
  const html = await res.clone().text()
  await cache.put(SHELL, res)
  const wanted = new Set(['/favicon.svg'])
  const find = (text) => { for (const m of text.matchAll(/\/?assets\/[\w.-]+\.(?:js|css|svg|png|woff2?)/g)) wanted.add('/' + m[0].replace(/^\//, '')) }
  find(html)
  for (const url of [...wanted]) {
    if (!url.endsWith('.js')) continue
    try { find(await (await fetch(url)).text()) } catch { /* ignoré */ }
  }
  const cached = new Set((await cache.keys()).map((r) => new URL(r.url).pathname))
  await Promise.all([...wanted].filter((u) => !cached.has(u)).map((u) => cache.add(u).catch(() => {})))
  // Nettoyage des fichiers d'anciennes versions
  for (const req of await cache.keys()) {
    const p = new URL(req.url).pathname
    if (p.startsWith('/assets/') && !wanted.has(p)) await cache.delete(req)
  }
}

self.addEventListener('install', (e) => { e.waitUntil(precache().catch(() => {}).then(() => self.skipWaiting())) })
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        if (res.ok) e.waitUntil(precache().catch(() => {})) // nouvelle version déployée : copie mise à jour
        return res
      }).catch(async () => (await caches.match(SHELL)) || Response.error()),
    )
    return
  }
  if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.svg') {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })),
    )
  }
})
