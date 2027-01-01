// Cadastro e edição de vinhos pelo painel: /api/stock?resource=wines, ?resource=image e ?action=wine.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mockReq, mockRes } = require('./helpers/http-mocks.js');
const auth = require('../lib/auth.js');
const Catalog = require('../js/catalog.js');
const { createStockHandler } = require('../lib/handlers/stock.js');

const PASSWORD = 'admin-pass';
const SECRET = 'test-secret';
const A = Catalog.MENU[0].slug;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const DATA_URL = 'data:image/jpeg;base64,' + JPEG.toString('base64');

const admin = () => ({ cookie: `${auth.SESSION_COOKIE_NAME}=${auth.signSession(PASSWORD, SECRET)}` });

function fakeDb() {
  const wines = new Map();
  const images = new Map();
  const stock = {};
  return {
    wines, images, stock,
    async ensureWinesSchema() {},
    async listWines() { return [...wines].map(([slug, data]) => ({ slug, data })); },
    async upsertWine(_e, slug, data) { wines.set(slug, data); },
    async saveWineImage(_e, slug, mime, data) { images.set(slug, { mime, data }); },
    async getWineImage(_e, slug) { return images.get(slug) || null; },
    async ensureStockSchema(_e, seed) { for (const r of seed) if (!(r.slug in stock)) stock[r.slug] = r.quantity; },
    async getStock() { return { ...stock }; },
    async setStock(_e, slug, qty) { stock[slug] = qty; }
  };
}

function call(db, req) {
  const handler = createStockHandler({ execute: async () => ({ rows: [] }), db, adminPassword: PASSWORD, sessionSecret: SECRET, now: () => 1234 });
  const res = mockRes();
  return handler(mockReq(req), res).then(() => res);
}
const save = (db, body, headers = admin()) => call(db, { method: 'POST', query: { action: 'wine' }, headers, body });
const novo = (extra = {}) => ({
  name: 'Casa Nova Reserva', category: 'Tinto', price: '57,64', country: 'Portugal', grape: 'Blend', abv: '13,5',
  description: 'Bom.', pairings: ['Carnes'], image: DATA_URL, quantity: 6, ...extra
});

test.afterEach(() => Catalog.applyOverrides([]));

test('only the admin can save a wine', async () => {
  const db = fakeDb();
  const res = await save(db, novo(), {});
  assert.equal(res.statusCode, 401);
  assert.equal(db.wines.size, 0);
  assert.equal(db.images.size, 0);
});

test('a new wine is saved with its photo and stock, and everyone can see it', async () => {
  const db = fakeDb();
  const res = await save(db, novo());
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.wine.slug, 'casa-nova-reserva');
  assert.equal(res.body.wine.price, 57.64);
  assert.equal(res.body.wine.image, '/api/stock?resource=image&slug=casa-nova-reserva&v=1234');
  assert.equal(db.stock['casa-nova-reserva'], 6);
  assert.equal(db.images.get('casa-nova-reserva').mime, 'image/jpeg');

  const list = await call(db, { query: { resource: 'wines' } });
  assert.equal(list.statusCode, 200);
  assert.match(list.headers['Cache-Control'], /no-store/);
  assert.deepEqual(list.body.wines.map((w) => w.slug), ['casa-nova-reserva']);

  const stockMap = await call(db, {});
  assert.equal(stockMap.body['casa-nova-reserva'], 6);
});

test('a new wine needs a photo and a whole-number stock', async () => {
  const db = fakeDb();
  assert.deepEqual((await save(db, novo({ image: undefined }))).body.errors, ['image']);
  assert.deepEqual((await save(db, novo({ quantity: -1 }))).body.errors, ['quantity']);
  assert.deepEqual((await save(db, novo({ price: 'abc' }))).body.errors, ['price']);
  assert.equal(db.wines.size, 0);
});

test('only a real, reasonably small JPEG is accepted as a photo', async () => {
  const db = fakeDb();
  const html = 'data:image/jpeg;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');
  const huge = 'data:image/jpeg;base64,' + Buffer.concat([JPEG, Buffer.alloc(700 * 1024)]).toString('base64');
  for (const image of [html, huge, 'data:image/svg+xml;base64,AAAA', 'https://example.com/a.jpg']) {
    const res = await save(db, novo({ image }));
    assert.equal(res.statusCode, 400, image.slice(0, 40));
    assert.deepEqual(res.body.errors, ['image']);
  }
  assert.equal(db.images.size, 0);
});

test('a name that already exists is refused', async () => {
  const db = fakeDb();
  const res = await save(db, novo({ name: Catalog.MENU[0].name.toUpperCase() }));
  assert.equal(res.statusCode, 409);
  assert.equal(db.wines.size, 0);
});

test('editing changes the price and keeps the photo and the code', async () => {
  const db = fakeDb();
  const current = Catalog.findBySlug(A);
  const res = await save(db, { ...current, slug: A, price: '99,90', image: undefined });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.wine.slug, A);
  assert.equal(db.wines.get(A).price, 99.9);
  assert.equal(db.wines.get(A).image, current.image);
  assert.equal(db.stock[A], undefined, 'editar não mexe no estoque');
});

test('renaming keeps the code, but cannot take the name of another wine', async () => {
  const db = fakeDb();
  const current = { ...Catalog.findBySlug(A) };
  const ok = await save(db, { ...current, slug: A, name: 'Outro Nome', image: undefined });
  assert.equal(ok.body.wine.slug, A);
  const clash = await save(db, { ...current, slug: A, name: Catalog.MENU[1].name, image: undefined });
  assert.equal(clash.statusCode, 409);
});

test('editing a wine that does not exist answers 404', async () => {
  const res = await save(fakeDb(), novo({ slug: 'nao-existe' }));
  assert.equal(res.statusCode, 404);
});

test('a hidden wine stays saved and comes back as hidden', async () => {
  const db = fakeDb();
  await save(db, { ...Catalog.findBySlug(A), slug: A, hidden: true, image: undefined });
  const list = await call(db, { query: { resource: 'wines' } });
  assert.equal(list.body.wines[0].hidden, true);
});

test('the stock of a new wine can be adjusted like any other', async () => {
  const db = fakeDb();
  await save(db, novo());
  Catalog.applyOverrides([]);
  const res = await call(db, { method: 'POST', headers: admin(), body: { slug: 'casa-nova-reserva', quantity: 2 } });
  assert.equal(res.statusCode, 200);
  assert.equal(db.stock['casa-nova-reserva'], 2);
});

test('the photo is served as it was sent and may be cached for good', async () => {
  const db = fakeDb();
  await save(db, novo());
  const res = await call(db, { query: { resource: 'image', slug: 'casa-nova-reserva' } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Content-Type'], 'image/jpeg');
  assert.match(res.headers['Cache-Control'], /immutable/);
  assert.deepEqual(res.body, JPEG);
  assert.equal((await call(db, { query: { resource: 'image', slug: 'outro' } })).statusCode, 404);
});

test('on a new database the wine tables are created before reading', async () => {
  const db = fakeDb();
  let created = false;
  const read = db.listWines;
  db.ensureWinesSchema = async () => { created = true; };
  db.listWines = async (e) => { if (!created) throw new Error('relation "wines" does not exist'); return read(e); };
  const res = await call(db, { query: { resource: 'wines' } });
  assert.equal(res.statusCode, 200);
  assert.equal(created, true);
});

test('the stock still answers if the wine tables cannot be read', async () => {
  const db = fakeDb();
  db.listWines = async () => { throw new Error('down'); };
  db.ensureWinesSchema = async () => { throw new Error('down'); };
  const res = await call(db, {});
  assert.equal(res.statusCode, 200);
  assert.equal(Object.keys(res.body).length, Catalog.MENU.length);
});
