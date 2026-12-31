/* ==========================================================================
   Sin Filtro — Service Worker Endurecido (100% Offline-First, Same-Origin)
   - Intercepta únicamente GET del mismo origen (cero peticiones externas).
   - Valida response.ok y response.type === 'basic' antes de cachear.
   - Rutas 100% relativas (./) para dominio raíz y subruta GitHub Pages.
   ========================================================================== */

const CACHE_VERSION = 'sin-filtro-v3.8.1';

const APP_SHELL_ASSETS = [
  './index.html',
  './manifest.json',
  './data/cartas.json',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './js/analytics.js',
  './js/app.js',
  './js/packs.js',
  './js/deck.js',
  './js/players.js',
  './js/previa.js',
  './js/timer.js',
  './js/story.js',
  './assets/icons/icon.svg',
  './assets/fonts/inter-latin.woff2',
  './assets/fonts/plus-jakarta-sans-latin.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.keys().then((existingKeys) => {
      const isUpgrade =
        existingKeys.some((key) => key !== CACHE_VERSION) ||
        Boolean(self.registration && self.registration.active);
      const cacheMode = isUpgrade ? 'reload' : 'default';

      return caches.open(CACHE_VERSION).then((cache) =>
        Promise.all(
          APP_SHELL_ASSETS.map((asset) => cache.add(new Request(asset, { cache: cacheMode })))
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Política estricta: solo GET y estrictamente mismo origen
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Excluir rutas internas de Vercel y el propio sw.js del caché del Service Worker
  if (url.pathname.startsWith('/_vercel/') || url.pathname.endsWith('/sw.js')) return;

  // Navegación HTML / shortcuts (?modo=...) -> Cache-First del shell HTML
  // Evita interceptar navegaciones directas a archivos no-HTML (manifest.json, sw.js, cartas.json)
  const isHtmlNavigation =
    request.mode === 'navigate' &&
    (!/\.[a-z0-9]+$/i.test(url.pathname) || url.pathname.endsWith('.html'));

  if (isHtmlNavigation) {
    event.respondWith(
      caches.open(CACHE_VERSION).then((cache) =>
        cache.match('./index.html').then((cached) => {
          if (cached) return cached;
          return fetch(request).then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put('./index.html', response.clone());
            }
            return response;
          });
        })
      )
    );
    return;
  }

  // Recursos estáticos y data/cartas.json -> Cache-First estricto con validación response.ok
  event.respondWith(
    caches.open(CACHE_VERSION).then((cache) =>
      cache.match(request, { ignoreSearch: false }).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === 'basic') {
            cache.put(request, response.clone());
          }
          return response;
        });
      })
    )
  );
});
