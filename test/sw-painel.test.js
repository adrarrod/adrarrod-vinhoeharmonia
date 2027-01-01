// test/sw-painel.test.js — o painel nunca é montado com arquivos guardados.
// A loja guarda estilos e catálogo no aparelho; o painel, aberto no mesmo
// navegador, pegava a cópia antiga e aparecia sem estilo (abas em branco).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SITE = 'https://www.vinhoeharmonia.com.br';
const SW = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

// true quando o service worker responde com a cópia guardada.
function answersFromCache(url, referrer) {
  const handlers = {};
  vm.runInNewContext(SW, {
    URL,
    self: {
      location: { hostname: 'www.vinhoeharmonia.com.br' },
      addEventListener: (name, fn) => { handlers[name] = fn; },
      skipWaiting() {},
      clients: { claim: async () => {} }
    },
    caches: { match: async () => ({}), keys: async () => [], open: async () => ({}) },
    fetch: async () => ({})
  });
  let answered = false;
  handlers.fetch({ request: { method: 'GET', url: SITE + url, referrer }, respondWith: () => { answered = true; } });
  return answered;
}

test('the panel always gets fresh styles and scripts', () => {
  for (const page of ['/admin.html', '/admin', '/admin.html?melhor_envio=conectado']) {
    assert.equal(answersFromCache('/css/styles.css', SITE + page), false, page);
    assert.equal(answersFromCache('/js/catalog.js', SITE + page), false, page);
  }
  assert.equal(answersFromCache('/admin.html', ''), false, 'the panel page itself');
});

test('the store keeps using its saved copy', () => {
  for (const referrer of ['', SITE + '/', SITE + '/index.html?item=3-autores', SITE + '/clube.html']) {
    assert.equal(answersFromCache('/css/styles.css', referrer), true, referrer || 'no referrer');
  }
});
