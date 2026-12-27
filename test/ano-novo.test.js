// test/ano-novo.test.js — curadoria de Ano Novo (index.html#ano-novo)
// As animações continuam na pasta natal-video/, herdada da curadoria de Natal.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Catalog = require('../js/catalog.js');
const Colecoes = require('../js/colecoes.js');

const ROOT = path.join(__dirname, '..');
const VIDEO_DIR = path.join(ROOT, 'natal-video');
const anoNovo = () => Colecoes.COLLECTIONS.find((c) => c.slug === 'ano-novo');
const DAY = new Date(2026, 11, 27);

// A lista que o dono da loja passou, prato a prato.
const MENU_DE_ANO_NOVO = [
  ['Peru Assado', 'peru', ['charming-rabbit-chardonnay', 'deinhard-green-label-riesling']],
  ['Churrasco', 'picanha', ['mr-rabbit-tinto-pays-d-oc-igp-syrah', 'sutter-home']],
  ['Bacalhau', 'bacalhau', ['herdade-do-gamito-tinto-alicante-bouschet', 'pescada-blend-verde']],
  ['Lombo', 'assado', ['montana-de-chile-classic-chardonnay', 'miolo-wild-ganmay']],
  ['Salmão', 'salmao', ['mon-bouquet-de-provence', 'romanica-pinot-grigio']],
  ['Bolo de Chocolate', 'bolo', ['martha-s-moscatel-do-douro', 'martha-s-porto-tawny']]
];

test('the New Year page has the six dishes in order, with the dessert last', () => {
  const c = anoNovo();
  assert.ok(c, 'new year collection missing');
  assert.equal(c.title, 'Curadoria de Ano Novo');
  assert.deepEqual(c.dishes.map((d) => [d.title, d.id, d.wines]), MENU_DE_ANO_NOVO);
  for (const [, , wines] of MENU_DE_ANO_NOVO) for (const slug of wines) assert.ok(Catalog.findBySlug(slug), slug);
});

test('its wine list is the dishes\' wines, so cart, stock and counters work like any collection', () => {
  assert.deepEqual(anoNovo().wines, MENU_DE_ANO_NOVO.flatMap((d) => d[2]));
});

test('the home shows the New Year banner with a button to the curation', () => {
  const c = anoNovo();
  assert.equal(c.hidden, undefined, 'open to the public');
  assert.equal(c.teaser, undefined, 'the banner is a link');
  assert.equal(c.ctaText, 'Ver a curadoria');
  assert.equal(c.until, undefined, 'stays up until we are asked to take it down');
  assert.deepEqual(Colecoes.activeCollections(DAY).map((x) => x.slug), ['ano-novo']);
  assert.equal(Colecoes.findActive('ano-novo', DAY).slug, 'ano-novo');
});

test('a hidden collection never shows a banner, whatever the list', () => {
  const list = [{ slug: 'a', hidden: true, wines: ['3-autores'] }, { slug: 'b', wines: ['3-autores'] }];
  assert.deepEqual(Colecoes.activeCollections(DAY, list).map((c) => c.slug), ['b']);
  assert.equal(Colecoes.findActive('a', DAY, list).slug, 'a');
});

test('a sold-out wine leaves its dish, and a dish with no wine left is not shown', () => {
  const all = Colecoes.availableDishes(anoNovo(), () => false);
  assert.equal(all.length, 6);

  const gone = new Set(['deinhard-green-label-riesling', 'mr-rabbit-tinto-pays-d-oc-igp-syrah', 'sutter-home']);
  const left = Colecoes.availableDishes(anoNovo(), (slug) => gone.has(slug));
  assert.deepEqual(left.map((d) => d.id), ['peru', 'bacalhau', 'assado', 'salmao', 'bolo']);
  assert.deepEqual(left[0].wines, ['charming-rabbit-chardonnay']);
  assert.equal(left[0].title, 'Peru Assado');
});

test('checking what is available does not change the saved list', () => {
  Colecoes.availableDishes(anoNovo(), () => true);
  assert.deepEqual(anoNovo().dishes.map((d) => d.wines), MENU_DE_ANO_NOVO.map((d) => d[2]));
});

test('on a wide screen the animation is on the left and the wines on the right', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
  const start = css.indexOf('/* Tela larga: animação à esquerda');
  assert.ok(start !== -1, 'wide screen block missing');
  const block = css.slice(start, start + 600);
  assert.match(block, /@media \(min-width: 820px\)/);
  assert.match(block, /grid-template-areas: "video vinhos";/);
  assert.match(block, /grid-template-columns: minmax\(0, 7fr\) minmax\(0, 5fr\);/, 'the animation keeps the wider column');
});

test('each dish has its video, a cover picture and a text for who cannot see it', () => {
  const expected = [];
  for (const d of anoNovo().dishes) {
    assert.equal(d.video, `natal-video/${d.id}.mp4`);
    assert.equal(d.poster, `natal-video/${d.id}.jpg`);
    assert.ok(d.alt && d.alt.length > 10, d.id);
    expected.push(`${d.id}.mp4`, `${d.id}.jpg`);
  }
  assert.deepEqual(fs.readdirSync(VIDEO_DIR).sort(), expected.sort());
});

// Nomes das "caixas" principais de um MP4, na ordem em que aparecem no arquivo.
function topBoxes(buf) {
  const names = [];
  for (let i = 0; i + 8 <= buf.length;) {
    const size = buf.readUInt32BE(i);
    names.push(buf.toString('latin1', i + 4, i + 8));
    if (size < 8) break;
    i += size;
  }
  return names;
}

test('the videos are light, silent and ready to start before downloading entirely', () => {
  for (const d of anoNovo().dishes) {
    const buf = fs.readFileSync(path.join(ROOT, d.video));
    assert.ok(buf.length < 1.2 * 1024 * 1024, `${d.id} weighs ${buf.length} bytes`);
    assert.ok(!buf.includes(Buffer.from('soun', 'latin1')), `${d.id} still has an audio track`);
    const boxes = topBoxes(buf);
    assert.ok(boxes.indexOf('moov') !== -1 && boxes.indexOf('moov') < boxes.indexOf('mdat'), `${d.id} index is at the end`);
    assert.ok(fs.statSync(path.join(ROOT, d.poster)).size < 150 * 1024, `${d.id} cover is heavy`);
  }
});

test('the original heavy videos stay on the computer: not in git and not published', () => {
  for (const file of ['.gitignore', '.vercelignore']) {
    const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/);
    assert.ok(lines.includes('Animações/'), file);
  }
});

// Roda o sw.js de verdade com um "navegador" de mentira.
function serviceWorker() {
  const handlers = {};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), {
    self: { addEventListener: (name, fn) => { handlers[name] = fn; }, skipWaiting() {}, clients: { claim() {} } },
    caches: { match: async () => undefined, open: async () => ({ addAll: async () => {} }), keys: async () => [], delete: async () => true },
    fetch: async () => ({})
  });
  return (url) => {
    let answered = false;
    handlers.fetch({ request: { method: 'GET', url }, respondWith: () => { answered = true; } });
    return answered;
  };
}

test('the app cache leaves videos to the browser, which iPhone needs to play them', () => {
  const answers = serviceWorker();
  assert.equal(answers('https://loja.example/natal-video/peru.mp4'), false);
  assert.equal(answers('https://loja.example/css/styles.css'), true);
});

// Largura e altura de um JPEG, lidas do próprio arquivo.
function jpegSize(file) {
  const buf = fs.readFileSync(path.join(ROOT, file));
  for (let i = 2; i + 9 < buf.length;) {
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error('no size in ' + file);
}

test('the banner with a button shows the whole picture: nothing is cut at the top or bottom', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8');
  const wide = /\.banner-link img \{[^}]*aspect-ratio: (\d+) \/ (\d+);/.exec(css);
  assert.ok(wide, 'banner ratio not found');
  for (const c of Colecoes.COLLECTIONS.filter((x) => !x.teaser)) {
    const size = jpegSize(c.bannerDesktop);
    assert.equal(size.width / size.height, wide[1] / wide[2], `${c.slug} desktop`);
    const phone = jpegSize(c.bannerMobile);
    assert.equal(phone.width / phone.height, 2, `${c.slug} phone (2:1)`);
  }
});

test('the New Year banner uses the 2027 picture, with its own text for who cannot see it', () => {
  const c = anoNovo();
  assert.equal(c.bannerDesktop, 'colecoes-img/ano-novo-desktop.jpg');
  assert.equal(c.bannerMobile, 'colecoes-img/ano-novo-mobile.jpg');
  assert.match(c.bannerAlt, /Ano Novo/);
  assert.match(c.bannerAlt, /2027/);
  assert.match(c.bannerAlt, /fogos/);
});

test('nothing the customer reads still talks about Christmas', () => {
  const c = anoNovo();
  const texts = [c.slug, c.title, c.intro, c.ctaText, c.bannerAlt].concat(c.dishes.flatMap((d) => [d.title, d.alt]));
  assert.doesNotMatch(texts.join(' | '), /natal|noel|renas|trenó/i);
  assert.equal(Colecoes.findActive('natal', DAY), undefined, 'the old address just opens the store');
});
