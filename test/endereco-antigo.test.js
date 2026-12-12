// test/endereco-antigo.test.js — quem usou o endereço antigo não fica preso nele.
// O service worker guardou a loja no celular/navegador e, com o domínio antigo
// redirecionando TUDO (inclusive o sw.js), ele nunca se atualizava: o aplicativo
// continuava mostrando a loja velha, com a chave PIX errada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const OLD = 'vinho-harmonia.vercel.app';
const NEW = 'https://www.vinhoeharmonia.com.br';
const SW = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

// Roda o sw.js num "navegador" de mentira com o endereço dado.
function run(hostname) {
  const handlers = {};
  const done = { deleted: [], unregistered: false, navigated: [], skipped: false, cached: false };
  const client = { url: `https://${hostname}/?pedido=1#natal`, navigate: async (url) => { done.navigated.push(url); } };
  vm.runInNewContext(SW, {
    URL,
    self: {
      location: { hostname },
      addEventListener: (name, fn) => { handlers[name] = fn; },
      skipWaiting() { done.skipped = true; },
      registration: { unregister: async () => { done.unregistered = true; } },
      clients: { claim: async () => {}, matchAll: async () => [client] }
    },
    caches: {
      keys: async () => ['vinho-harmonia-shell-v42', 'outro'],
      delete: async (key) => { done.deleted.push(key); return true; },
      open: async () => ({ addAll: async () => { done.cached = true; } }),
      match: async () => undefined
    },
    fetch: async () => ({})
  });
  const emit = async (name) => {
    const waits = [];
    if (handlers[name]) handlers[name]({ waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  };
  return { handlers, done, emit };
}

test('on the old address the service worker erases the saved store and sends the customer to the new one', async () => {
  const { handlers, done, emit } = run(OLD);
  await emit('install');
  assert.equal(done.skipped, true, 'takes over at once');
  assert.equal(done.cached, false, 'saves nothing');
  await emit('activate');
  assert.deepEqual(done.deleted, ['vinho-harmonia-shell-v42', 'outro']);
  assert.equal(done.unregistered, true);
  assert.deepEqual(done.navigated, [`${NEW}/?pedido=1#natal`], 'same page, new address');
  assert.equal(handlers.fetch, undefined, 'never answers from a saved copy');
});

test('on the store address the app keeps working as before', async () => {
  const { handlers, done, emit } = run('www.vinhoeharmonia.com.br');
  await emit('install');
  assert.equal(done.cached, true);
  await emit('activate');
  assert.equal(done.unregistered, false);
  assert.deepEqual(done.navigated, []);
  assert.equal(typeof handlers.fetch, 'function');
});

test('the old address redirects its pages but leaves the update file and the API reachable', () => {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const rules = config.redirects;
  for (const rule of rules) {
    assert.deepEqual(rule.has, [{ type: 'host', value: OLD }], 'only the old address is affected');
    assert.ok(rule.destination.startsWith(NEW), rule.destination);
    assert.equal(rule.permanent, true);
  }
  assert.ok(rules.some((r) => r.source === '/'), 'the home');
  const pattern = rules.map((r) => /^\/:path\((.*)\)$/.exec(r.source)).find(Boolean);
  assert.ok(pattern, 'rule for the other pages');
  const redirects = (p) => new RegExp(`^(?:${pattern[1]})$`).test(p);
  for (const page of ['index.html', 'clube.html', 'area-assinante.html', 'img/x.jpg']) assert.ok(redirects(page), page);
  // sw.js: é por ele que a cópia velha se apaga. api/: avisos do Mercado Pago.
  for (const kept of ['sw.js', 'api/mp-webhook', 'api/melhor-envio-callback']) assert.ok(!redirects(kept), kept);
});
