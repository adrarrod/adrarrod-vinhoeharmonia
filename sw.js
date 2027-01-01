// Incrementar a cada mudança em qualquer arquivo do SHELL_ASSETS: o fetch é
// cache-first sem revalidação, então sem um nome novo quem já instalou o
// service worker continua rodando a versão antiga indefinidamente.
const CACHE_NAME = 'vinho-harmonia-shell-v53';
const SHELL_ASSETS = [
  '/', '/index.html', '/css/styles.css',
  '/js/analytics.js', '/js/catalog.js', '/js/promocao.js', '/js/pricing.js', '/js/harmonizacao.js', '/js/colecoes.js', '/js/store.js',
  '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png'
];

// Endereço antigo: quem abriu a loja por ele tem uma cópia guardada que nunca se
// atualizava. Aqui o service worker só apaga a cópia, se desliga e leva o
// cliente para o endereço novo. (O vercel.json redireciona o resto do site, mas
// deixa este arquivo passar, senão o navegador não consegue atualizá-lo.)
const OLD_HOST = 'vinho-harmonia.vercel.app';
const NEW_ORIGIN = 'https://www.vinhoeharmonia.com.br';

function isAdminPage(url) {
  return /^https?:\/\/[^/]+\/admin(\.html)?([?#]|$)/.test(url || '');
}

if (self.location && self.location.hostname === OLD_HOST) {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
      for (const key of await caches.keys()) await caches.delete(key);
      await self.clients.claim();
      const open = await self.clients.matchAll({ type: 'window' });
      await self.registration.unregister();
      await Promise.all(open.map((client) => {
        const url = new URL(client.url);
        return client.navigate(NEW_ORIGIN + url.pathname + url.search + url.hash);
      }));
    })());
  });
} else {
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
    // O painel vem sempre da rede: com o estilo ou o catálogo guardados pela
    // loja, uma versão nova dele abria sem estilo.
    if (isAdminPage(event.request.url) || isAdminPage(event.request.referrer)) return;
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
  });
}
