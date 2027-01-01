// Venda direta lançada pela dona da loja, e o preço do painel valendo nos pedidos do site.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mockReq, mockRes } = require('./helpers/http-mocks.js');
const auth = require('../lib/auth.js');
const Catalog = require('../js/catalog.js');
const svc = require('../lib/orders-service.js');
const stock = require('../lib/stock-service.js');
const { createOrdersHandler } = require('../lib/handlers/orders.js');

const PASSWORD = 'admin-pass';
const SECRET = 'test-secret';
const NOW = Date.parse('2027-01-10T15:00:00Z');
const WINE = Catalog.findBySlug('porta-6');

test.afterEach(() => Catalog.applyOverrides([]));

// Banco falso: `wines` são as edições do painel; `enough` diz se há estoque.
function setup({ wines = [], enough = true } = {}) {
  const calls = [];
  const execute = async (text, params) => {
    calls.push({ text, params });
    if (text.startsWith('SELECT slug, data FROM wines')) return { rows: wines };
    if (text.startsWith('INSERT INTO orders')) return { rows: [{ id: 5 }] };
    if (text.startsWith('UPDATE stock')) return { rows: enough ? [{ quantity: 0 }] : [] };
    return { rows: [] };
  };
  const inserted = () => {
    const call = calls.find((c) => c.text.startsWith('INSERT INTO orders'));
    if (!call) return null;
    const p = call.params;
    return {
      fullName: p[0], birthDate: p[1], cpf: p[2], phone: p[3], email: p[4], deliveryType: p[5], street: p[6],
      items: JSON.parse(p[9]), subtotal: p[15], discount: p[16], freight: p[17], total: p[18],
      payment: p[19], source: p[21], createdAt: p[22]
    };
  };
  return { deps: { execute, now: () => NOW }, calls, inserted };
}

const sale = (extra = {}) => ({
  customer: { fullName: ' Ana Souza ', phone: '' },
  deliveryType: 'pickup',
  address: '',
  items: [{ slug: 'porta-6', qty: 2, price: 50 }],
  freight: 0,
  paymentMethod: 'cash',
  saleDate: '2027-01-10',
  ...extra
});

// ---- venda direta ---------------------------------------------------------

test('a sale needs only a name and the wines, with no freight', async () => {
  const { deps, inserted } = setup();
  const order = await svc.createManualOrder(deps, sale());
  assert.deepEqual({ id: order.id, subtotal: order.subtotal, freight: order.freight, total: order.total },
    { id: 5, subtotal: 100, freight: 0, total: 100 });
  const row = inserted();
  assert.equal(row.fullName, 'Ana Souza');
  assert.equal(row.birthDate, null);
  assert.equal(row.cpf, '');
  assert.equal(row.email, '');
  assert.equal(row.deliveryType, 'pickup');
  assert.equal(row.payment, 'cash');
  assert.equal(row.source, 'manual');
  assert.equal(row.discount, 0);
  assert.equal(row.createdAt, null, 'venda de hoje fica com a hora de agora');
  assert.deepEqual(row.items, [{ slug: 'porta-6', name: WINE.name, price: 50, qty: 2 }]);
});

test('freight is added when she charges it', async () => {
  const { deps, inserted } = setup();
  const order = await svc.createManualOrder(deps, sale({ deliveryType: 'delivery', address: ' Rua A, 10 ', freight: 18.5, paymentMethod: 'pix' }));
  assert.equal(order.total, 118.5);
  assert.equal(inserted().freight, 18.5);
  assert.equal(inserted().street, 'Rua A, 10');
});

test('an earlier sale keeps its date', async () => {
  const { deps, inserted } = setup();
  await svc.createManualOrder(deps, sale({ saleDate: '2027-01-03' }));
  assert.equal(inserted().createdAt, '2027-01-03T12:00:00-03:00');
});

test('the bottles leave the stock, and without enough nothing is written', async () => {
  const ok = setup();
  await svc.createManualOrder(ok.deps, sale());
  assert.ok(ok.calls.some((c) => c.text.startsWith('UPDATE stock') && c.params[0] === 'porta-6' && c.params[1] === 2));

  const short = setup({ enough: false });
  await assert.rejects(() => svc.createManualOrder(short.deps, sale()), stock.OutOfStockError);
  assert.equal(short.inserted(), null);
});

test('each wrong field is named and nothing is written', async () => {
  const cases = [
    [{ customer: { fullName: ' ' } }, 'fullName'],
    [{ items: [] }, 'items'],
    [{ items: [{ slug: 'nao-existe', qty: 1, price: 1 }] }, 'items'],
    [{ items: [{ slug: 'porta-6', qty: 0, price: 1 }] }, 'items'],
    [{ items: [{ slug: 'porta-6', qty: 1, price: -1 }] }, 'items'],
    [{ items: [{ slug: 'porta-6', qty: 1 }] }, 'items'],
    [{ deliveryType: 'drone' }, 'deliveryType'],
    [{ paymentMethod: 'fiado' }, 'paymentMethod'],
    [{ freight: -1 }, 'freight'],
    [{ freight: '10' }, 'freight'],
    [{ saleDate: '2027-01-11' }, 'saleDate'],
    [{ saleDate: 'ontem' }, 'saleDate'],
    [{ saleDate: '2027-02-30' }, 'saleDate']
  ];
  for (const [extra, field] of cases) {
    const { deps, inserted } = setup();
    await assert.rejects(() => svc.createManualOrder(deps, sale(extra)),
      (err) => err instanceof svc.ValidationError && err.errors.includes(field), JSON.stringify(extra));
    assert.equal(inserted(), null);
  }
});

test('the orders table accepts a sale with no birth date and remembers where it came from', async () => {
  const { deps, calls } = setup();
  await svc.createManualOrder(deps, sale());
  assert.ok(calls.some((c) => /ADD COLUMN IF NOT EXISTS source/.test(c.text)));
  assert.ok(calls.some((c) => /ALTER COLUMN birth_date DROP NOT NULL/.test(c.text)));
});

// ---- pedidos do site com o que foi mudado no painel -----------------------

const siteOrder = (items) => ({
  customer: { fullName: 'Maria Silva', birthDate: '1990-05-20', cpf: '111.222.333-44', phone: '11987654321', email: 'maria@example.com' },
  delivery: { type: 'delivery', address: { street: 'Rua A', number: '10', complement: '', cep: '01000-000', neighborhood: 'Centro', city: 'São Paulo', state: 'SP' }, freightCost: 15 },
  items,
  couponCode: null,
  paymentMethod: 'pix'
});
const edited = (data) => [{ slug: 'porta-6', data: { ...WINE, ...data } }];

test('the site charges the price set in the panel', async () => {
  const { deps, inserted } = setup({ wines: edited({ price: 40 }) });
  await svc.createOrder(deps, siteOrder([{ slug: 'porta-6', qty: 1, price: 57.1, shownPrice: 57.1 }]));
  assert.equal(inserted().items[0].price, 40);
  assert.equal(inserted().source, 'site');
});

test('a price that went up is shown to the customer before the order exists', async () => {
  const { deps, inserted, calls } = setup({ wines: edited({ price: 70 }) });
  await assert.rejects(() => svc.createOrder(deps, siteOrder([{ slug: 'porta-6', qty: 1, price: 57.1, shownPrice: 57.1 }])),
    (err) => err instanceof svc.PriceChangedError && err.items[0].slug === 'porta-6' && err.items[0].price === 70);
  assert.equal(inserted(), null);
  assert.ok(!calls.some((c) => c.text.startsWith('UPDATE stock')), 'nenhuma garrafa fica presa');
});

test('a hidden wine cannot be ordered on the site, but she can still sell it', async () => {
  const site = setup({ wines: edited({ hidden: true }) });
  await assert.rejects(() => svc.createOrder(site.deps, siteOrder([{ slug: 'porta-6', qty: 1 }])),
    (err) => err instanceof svc.ValidationError && err.errors.includes('items'));

  const direct = setup({ wines: edited({ hidden: true }) });
  await svc.createManualOrder(direct.deps, sale());
  assert.equal(direct.inserted().source, 'manual');
});

test('a wine created in the panel can be ordered on the site', async () => {
  const wines = [{ slug: 'vinho-novo', data: { name: 'Vinho Novo', category: 'Tinto', price: 80, country: 'Uruguai', grape: 'Tannat', abv: 13, description: '', pairings: [], image: 'x' } }];
  const { deps, inserted } = setup({ wines });
  await svc.createOrder(deps, siteOrder([{ slug: 'vinho-novo', qty: 1, price: 80 }]));
  assert.equal(inserted().items[0].name, 'Vinho Novo');
  assert.equal(inserted().items[0].price, 80);
});

// ---- API ------------------------------------------------------------------

function call(deps, req) {
  const handler = createOrdersHandler({ ...deps, adminPassword: PASSWORD, sessionSecret: SECRET });
  const res = mockRes();
  return handler(mockReq(req), res).then(() => res);
}
const admin = () => ({ cookie: `${auth.SESSION_COOKIE_NAME}=${auth.signSession(PASSWORD, SECRET)}` });
const manual = (deps, body, headers = admin()) => call(deps, { method: 'POST', query: { action: 'manual' }, headers, body });

test('only the admin can record a sale', async () => {
  const { deps, calls } = setup();
  const res = await manual(deps, sale(), {});
  assert.equal(res.statusCode, 401);
  assert.equal(calls.length, 0);
});

test('the API answers 201, 400 and 409 for a manual sale', async () => {
  assert.equal((await manual(setup().deps, sale())).statusCode, 201);
  const bad = await manual(setup().deps, sale({ items: [] }));
  assert.equal(bad.statusCode, 400);
  assert.deepEqual(bad.body.errors, ['items']);
  const short = await manual(setup({ enough: false }).deps, sale());
  assert.equal(short.statusCode, 409);
  assert.equal(short.body.error, 'out_of_stock');
});

test('the API answers 409 with the new prices', async () => {
  const { deps } = setup({ wines: edited({ price: 70 }) });
  const res = await call(deps, { method: 'POST', body: siteOrder([{ slug: 'porta-6', qty: 1, price: 57.1, shownPrice: 57.1 }]) });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error, 'price_changed');
  assert.equal(res.body.items[0].price, 70);
});
