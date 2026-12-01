// Incrementar a cada mudança em qualquer arquivo do SHELL_ASSETS: o fetch é
// cache-first sem revalidação, então sem um nome novo quem já instalou o
// service worker continua rodando a versão antiga indefinidamente.
const CACHE_NAME = 'vinho-harmonia-shell-v37';
const SHELL_ASSETS = [
  '/', '/index.html', '/css/styles.css',
  '/js/catalog.js', '/js/promocao.js', '/js/pricing.js', '/js/harmonizacao.js', '/js/colecoes.js', '/js/store.js',
  '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.url.includes('/api/')) return;
  // Vídeo é pedido aos pedaços; o navegador (principalmente o do iPhone) cuida
  // disso melhor sem o service worker no meio.
  if (/\.mp4($|\?)/.test(event.request.url)) return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
