// Service Worker básico do Velho Barba.
// - Assets estáticos (/_next/static, /icons): cache-first (são versionados/imutáveis).
// - Navegação: sempre rede; sem conexão, mostra /offline.
// - Nunca cacheia HTML autenticado nem chamadas ao Supabase (dados de outros usuários
//   poderiam vazar em aparelhos compartilhados).

const VERSAO = 'v2'
const CACHE_ESTATICO = `velho-barba-estatico-${VERSAO}`
const PAGINA_OFFLINE = '/offline'
const PRECACHE = [PAGINA_OFFLINE, '/icons/icon-192.png', '/icons/icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_ESTATICO).then((cache) => cache.addAll(PRECACHE)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((chaves) =>
        Promise.all(
          chaves.filter((c) => c.startsWith('velho-barba-') && c !== CACHE_ESTATICO).map((c) => caches.delete(c)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(PAGINA_OFFLINE)))
    return
  }

  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(request).then(
        (cacheado) =>
          cacheado ||
          fetch(request).then((resposta) => {
            if (resposta.ok) {
              const copia = resposta.clone()
              caches.open(CACHE_ESTATICO).then((cache) => cache.put(request, copia))
            }
            return resposta
          }),
      ),
    )
  }
})
