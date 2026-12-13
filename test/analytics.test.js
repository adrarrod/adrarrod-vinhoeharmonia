// test/analytics.test.js — Google Analytics só com o "Aceitar" do cliente
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Analytics = require('../js/analytics.js');
const Catalog = require('../js/catalog.js');
const Clube = require('../js/clube.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ID = 'G-WMMJF4HPWJ';

// Um "navegador" mínimo: elementos com filhos, texto e clique.
function element(tag) {
  const el = {
    tag, children: [], attrs: {}, listeners: {}, className: '', textContent: '', parent: null,
    appendChild(child) { child.parent = el; el.children.push(child); return child; },
    setAttribute(k, v) { el.attrs[k] = v; },
    addEventListener(name, fn) { el.listeners[name] = fn; },
    remove() { if (el.parent) el.parent.children = el.parent.children.filter((c) => c !== el); },
    click() { el.listeners.click(); }
  };
  return el;
}
const all = (el) => [el, ...el.children.flatMap(all)];

function browser({ hostname = 'www.vinhoeharmonia.com.br', stored = null, search = '', cookie = '' } = {}) {
  const head = element('head');
  const body = element('body');
  const footer = element('footer');
  body.appendChild(footer);
  const data = new Map(stored ? [['vh_consent', stored]] : []);
  const cookieWrites = [];
  const win = {
    location: { hostname, origin: 'https://' + hostname, pathname: '/', search, hash: '#natal' },
    localStorage: { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, v) },
    document: {
      head, body, createElement: element,
      querySelector: (sel) => (sel === '.site-footer' ? footer : null),
      get cookie() { return cookie; },
      set cookie(v) { cookieWrites.push(v); }
    }
  };
  const scripts = () => all(head).filter((e) => e.tag === 'script');
  const banner = () => all(body).find((e) => e.className === 'cookie-banner');
  const button = (label) => all(body).find((e) => e.tag === 'button' && e.textContent === label);
  const commands = () => (win.dataLayer || []).map((a) => Array.from(a));
  return { win, data, scripts, banner, button, commands, cookieWrites, footer };
}

test('before the customer chooses, nothing goes to Google and the notice is shown', () => {
  const b = browser();
  const a = Analytics.create(b.win);
  a.init();
  a.track('add_to_cart', { value: 1 });
  assert.equal(b.scripts().length, 0);
  assert.equal(b.win.dataLayer, undefined);
  assert.ok(b.banner(), 'notice shown');
  assert.ok(b.button('Aceitar') && b.button('Recusar'), 'both choices offered');
});

test('accepting loads Analytics with our ID, without advertising features, and remembers it', () => {
  const b = browser();
  const a = Analytics.create(b.win);
  a.init();
  b.button('Aceitar').click();
  assert.equal(b.data.get('vh_consent'), 'granted');
  assert.equal(b.banner(), undefined);
  assert.equal(b.scripts()[0].src, 'https://www.googletagmanager.com/gtag/js?id=' + ID);
  const config = b.commands().find((c) => c[0] === 'config');
  assert.equal(config[1], ID);
  assert.equal(config[2].allow_google_signals, false);
  assert.equal(config[2].allow_ad_personalization_signals, false);
  assert.equal(b.commands().find((c) => c[0] === 'consent')[2].ad_storage, 'denied');
  a.track('add_to_cart', { value: 10 });
  assert.deepEqual(b.commands().at(-1), ['event', 'add_to_cart', { value: 10 }]);
});

test('refusing keeps Google out, and the notice does not come back', () => {
  const b = browser();
  const a = Analytics.create(b.win);
  a.init();
  b.button('Recusar').click();
  a.track('purchase', {});
  assert.equal(b.data.get('vh_consent'), 'denied');
  assert.equal(b.scripts().length, 0);
  const again = browser({ stored: 'denied' });
  Analytics.create(again.win).init();
  assert.equal(again.banner(), undefined);
  assert.equal(again.scripts().length, 0);
});

test('who already accepted is measured without being asked again', () => {
  const b = browser({ stored: 'granted' });
  Analytics.create(b.win).init();
  assert.equal(b.banner(), undefined);
  assert.equal(b.scripts().length, 1);
});

test('test copies of the site (computer, previews) never send data', () => {
  const b = browser({ stored: 'granted', hostname: 'localhost' });
  const a = Analytics.create(b.win);
  a.init();
  a.track('purchase', {});
  assert.equal(b.scripts().length, 0);
  assert.equal(b.win.dataLayer, undefined);
});

test('the page address sent to Google has no order number, but keeps the campaign tags', () => {
  const b = browser({ stored: 'granted', search: '?pedido=12&pagamento=sucesso&utm_source=instagram&item=x' });
  Analytics.create(b.win).init();
  const config = b.commands().find((c) => c[0] === 'config');
  assert.equal(config[2].page_location, 'https://www.vinhoeharmonia.com.br/?utm_source=instagram#natal');
});

test('the customer can change their mind from the footer: tracking stops and its cookies are erased', () => {
  const b = browser({ stored: 'granted', cookie: '_ga=GA1.1; _ga_WMMJF4HPWJ=GS1; other=1' });
  const a = Analytics.create(b.win);
  a.init();
  b.button('Preferências de cookies').click();
  b.button('Recusar').click();
  assert.equal(b.data.get('vh_consent'), 'denied');
  assert.equal(b.win['ga-disable-' + ID], true);
  assert.ok(b.cookieWrites.some((c) => c.startsWith('_ga=; Max-Age=0')));
  assert.ok(b.cookieWrites.some((c) => c.startsWith('_ga_WMMJF4HPWJ=; Max-Age=0')));
  assert.ok(!b.cookieWrites.some((c) => c.startsWith('other=')));
  const before = b.commands().length;
  a.track('add_to_cart', {});
  assert.equal(b.commands().length, before);
});

test('a purchase event carries wines and values only, nothing about the person', () => {
  assert.deepEqual(
    Analytics.itemsOf([{ slug: 'porta-6', name: 'Porta 6', price: 57.1, qty: 2, note: 'presente para Maria' }]),
    [{ item_id: 'porta-6', item_name: 'Porta 6', price: 57.1, quantity: 2 }]
  );
  const store = read('js/store.js');
  for (const event of ['view_item', 'add_to_cart', 'begin_checkout', 'purchase']) {
    assert.ok(store.includes(`track('${event}'`), event);
  }
  const calls = store.match(/track\('[a-z_]+', \{[\s\S]*?\}\);/g).join('\n');
  assert.doesNotMatch(calls, /customer|cpf|phone|email|address|fullName|\.note/i);
});

test('the public pages measure; private areas do not', () => {
  for (const page of ['index.html', 'blog.html', 'clube.html', 'harmonizacao.html', 'termos.html', 'privacidade.html']) {
    assert.ok(read(page).includes('<script src="js/analytics.js"></script>'), page);
  }
  for (const page of ['admin.html', 'area-assinante.html', 'questionario.html']) {
    assert.doesNotMatch(read(page), /analytics\.js/, page);
  }
  assert.ok(read('sw.js').includes("'/js/analytics.js'"));
});

test('the privacy policy says what happens, with a new version date in both legal pages', () => {
  const policy = read('privacidade.html');
  assert.match(policy, /<h3 id="cookies">8\. Cookies/);
  assert.match(policy, /Google Analytics/);
  assert.match(policy, /Preferências de cookies/);
  assert.doesNotMatch(policy, /nem ferramentas de análise de audiência/);
  assert.equal(Clube.LEGAL_VERSION, '2026-12-13');
  for (const page of ['termos.html', 'privacidade.html']) assert.ok(read(page).includes('Última atualização: 13 de dezembro de 2026'), page);
});

test('what Google reads about the store matches the catalog', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /Curadoria de vinhos tintos com/);
  assert.equal((html.match(/Curadoria de vinhos tintos, brancos, rosés e espumantes/g) || []).length, 4);
  const prices = Catalog.MENU.map((w) => w.price);
  assert.ok(html.includes(`"priceRange": "R$ ${Math.floor(Math.min(...prices))} - R$ ${Math.ceil(Math.max(...prices))}"`));
});
