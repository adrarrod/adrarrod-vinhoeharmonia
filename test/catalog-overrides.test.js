// O que é editado ou cadastrado no painel vale por cima do catálogo do site.
const test = require('node:test');
const assert = require('node:assert/strict');
const Catalog = require('../js/catalog.js');

const A = Catalog.MENU[0].slug;
const ORIGINAL = { ...Catalog.MENU[0] };
const TOTAL = Catalog.MENU.length;

const novo = (extra = {}) => ({
  slug: 'vinho-novo', name: 'Vinho Novo', category: 'Tinto', price: 50, country: 'Portugal',
  grape: 'Blend', abv: 13, description: 'Teste', pairings: ['Carnes'], image: 'img/3-autores.jpg', ...extra
});

test.afterEach(() => Catalog.applyOverrides([]));

test('an edit replaces the fields of that wine only', () => {
  Catalog.applyOverrides([{ slug: A, price: 99.9, name: 'Nome Novo' }]);
  assert.equal(Catalog.findBySlug(A).price, 99.9);
  assert.equal(Catalog.findBySlug(A).name, 'Nome Novo');
  assert.equal(Catalog.findBySlug(A).country, ORIGINAL.country);
  assert.equal(Catalog.MENU.length, TOTAL);
});

test('a new wine joins the list and the filter options', () => {
  Catalog.applyOverrides([novo({ country: 'Uruguai' })]);
  assert.equal(Catalog.MENU.length, TOTAL + 1);
  assert.equal(Catalog.findBySlug('vinho-novo').initialStock, 0);
  assert.ok(Catalog.COUNTRIES.some((c) => c.value === 'Uruguai' && c.count === 1));
});

test('applying again starts from the site catalog, so nothing accumulates', () => {
  Catalog.applyOverrides([novo(), { slug: A, price: 1 }]);
  Catalog.applyOverrides([]);
  assert.equal(Catalog.MENU.length, TOTAL);
  assert.equal(Catalog.findBySlug(A).price, ORIGINAL.price);
});

test('a hidden wine is not offered anywhere, but can still be found by its code', () => {
  Catalog.applyOverrides([{ slug: A, hidden: true }]);
  assert.ok(Catalog.findBySlug(A), 'pedidos antigos e o clube precisam do nome');
  assert.equal(Catalog.isSoldOut(A, null), true);
  assert.equal(Catalog.isSoldOut(A, { [A]: 5 }), true);
  assert.ok(!Catalog.inStock(null).some((w) => w.slug === A));
  assert.ok(!Catalog.filterWines({}).some((w) => w.slug === A));
  assert.ok(!Catalog.suggestPairings(Catalog.MENU[1].slug, TOTAL).some((w) => w.slug === A));
  assert.equal(Catalog.COUNTRIES.reduce((sum, c) => sum + c.count, 0), TOTAL - 1);
});

test('rubbish from the server is ignored', () => {
  Catalog.applyOverrides(null);
  Catalog.applyOverrides([null, {}, { slug: '' }, 'x']);
  assert.equal(Catalog.MENU.length, TOTAL);
});
