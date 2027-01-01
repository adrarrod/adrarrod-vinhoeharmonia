// test/orders-freight.test.js — quem decide o frete cobrado é o servidor.
// Antes, o valor gravado (e cobrado no Mercado Pago) era o que o navegador
// mandava: bastava editar a requisição para pagar R$ 0.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const svc = require('../lib/orders-service.js');
const { createOrdersHandler } = require('../lib/handlers/orders.js');
const { mockReq, mockRes } = require('./helpers/http-mocks.js');
const Catalog = require('../js/catalog.js');

const CHEAP = 'ancelotta-giaretta'; // R$ 38,40

function fakeExecute(calls) {
  return async (text, params) => {
    calls.push({ text, params });
    if (text.startsWith('INSERT INTO orders')) return { rows: [{ id: 7 }] };
    if (text.startsWith('UPDATE stock')) return { rows: [{ quantity: 0 }] };
    return { rows: [] };
  };
}

function payload({ freightCost = 20, qty = 1, slug = CHEAP } = {}) {
  return {
    customer: { fullName: 'Maria Silva', birthDate: '1990-05-20', cpf: '111.222.333-44', phone: '11987654321', email: 'maria@example.com' },
    delivery: { type: 'delivery', address: { street: 'Rua A', number: '10', cep: '01310-100', neighborhood: 'Centro', city: 'São Paulo', state: 'SP' }, freightCost },
    items: [{ slug, qty }],
    couponCode: null,
    paymentMethod: 'pix'
  };
}

// Cotação de mentira: registra o que recebeu e responde o valor pedido.
function setup({ cost = 20, source = 'melhor-envio', fail = false } = {}) {
  const calls = [];
  const quoted = [];
  const deps = {
    execute: fakeExecute(calls),
    quoteFreight: async (_deps, input) => {
      quoted.push(input);
      if (fail) throw new Error('boom');
      return { cost, free: false, source };
    }
  };
  const wrote = () => calls.some((c) => /^(INSERT INTO orders|UPDATE stock)/.test(c.text));
  return { deps, calls, quoted, wrote };
}

test('the fixtures are what the tests expect', () => {
  assert.equal(Catalog.findBySlug(CHEAP).price, 38.4);
});

test('a forged freight of zero is refused, with the real value, and nothing is written', async () => {
  const { deps, wrote } = setup({ cost: 20 });
  await assert.rejects(() => svc.createOrder(deps, payload({ freightCost: 0 })), (err) => {
    assert.ok(err instanceof svc.FreightChangedError, err.name);
    assert.equal(err.freight, 20);
    return true;
  });
  assert.equal(wrote(), false, 'no stock taken and no order stored');
});

test('the order is stored and charged with the freight the server calculated', async () => {
  const { deps, calls } = setup({ cost: 20 });
  const order = await svc.createOrder(deps, payload({ freightCost: 20 }));
  assert.equal(order.freight, 20);
  assert.equal(order.total, 58.4);
  const insert = calls.find((c) => c.text.startsWith('INSERT INTO orders'));
  assert.ok(insert.params.includes(58.4), 'total stored');
});

test('when the server value is lower than what the customer saw, the customer pays the lower one', async () => {
  const { deps } = setup({ cost: 12.22 });
  const order = await svc.createOrder(deps, payload({ freightCost: 20 }));
  assert.equal(order.freight, 12.22);
});

test('the server quotes with the CEP, the amount paid for the wines and the number of bottles', async () => {
  const { deps, quoted } = setup({ cost: 20 });
  await svc.createOrder(deps, payload({ qty: 3 }));
  assert.deepEqual(quoted, [{ cep: '01310-100', subtotal: 115.2, bottles: 3 }]);
});

test('above the free shipping amount there is no freight, whatever the browser says, and no quote is needed', async () => {
  const { deps, quoted } = setup({ cost: 20 });
  const order = await svc.createOrder(deps, payload({ qty: 4, freightCost: 33 }));
  assert.equal(order.freight, 0);
  assert.equal(quoted.length, 0);
});

test('if Melhor Envio fails when the order arrives, a higher value the customer already saw is kept', async () => {
  const { deps } = setup({ cost: 15, source: 'fallback' });
  const order = await svc.createOrder(deps, payload({ freightCost: 31.24 }));
  assert.equal(order.freight, 31.24);
});

test('if Melhor Envio fails, the browser still cannot go below the fixed value', async () => {
  const { deps } = setup({ cost: 15, source: 'fallback' });
  await assert.rejects(() => svc.createOrder(deps, payload({ freightCost: 0 })), svc.FreightChangedError);
});

test('an unexpected error while quoting does not lose the sale: the fixed value applies', async () => {
  const { deps } = setup({ fail: true });
  const order = await svc.createOrder(deps, payload({ freightCost: 15 }));
  assert.equal(order.freight, 15);
});

test('with the real calculator, the bottles of every line are added up and sent to Melhor Envio', async () => {
  const weights = [];
  const calls = [];
  const order = await svc.createOrder({
    execute: fakeExecute(calls),
    env: { MELHOR_ENVIO_CEP_ORIGEM: '01000-000' },
    db: {
      async listWines() { return []; },
      async getMelhorEnvioTokens() { return { access_token: 't', refresh_token: 'r', expires_at: new Date(Date.now() + 9e8).toISOString() }; },
      // o pedido também consulta o interruptor da Black Friday neste "banco"
      async ensureSettingsSchema() {},
      async getSetting() { return null; }
    },
    fetchImpl: async (url, opts) => {
      weights.push(JSON.parse(opts.body).products[0].weight);
      return { ok: true, json: async () => [{ id: 1, price: '18' }] };
    }
  }, { ...payload({ freightCost: 18 }), items: [{ slug: CHEAP, qty: 2 }, { slug: 'chardonnay-giaretta', qty: 1 }] });
  assert.deepEqual(weights, [3]);
  assert.equal(order.freight, 18);
});

test('the API answers 409 with the new freight so the store can show it', async () => {
  const handler = createOrdersHandler({
    execute: fakeExecute([]), adminPassword: 'x', sessionSecret: 'y',
    quoteFreight: async () => ({ cost: 31.24, free: false, source: 'melhor-envio' })
  });
  const res = mockRes();
  await handler(mockReq({ method: 'POST', body: payload({ freightCost: 15 }) }), res);
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, { error: 'freight_changed', freight: 31.24 });
});

test('the store shows the new freight and asks the customer to confirm it', () => {
  const store = fs.readFileSync(path.join(__dirname, '..', 'js', 'store.js'), 'utf8');
  assert.match(store, /freight_changed/);
  assert.match(store, /subtotal: payableSubtotal\(\), bottles: cartCount\(\)/, 'the quote uses the same amount as the server');
});

test('the order API gets the Melhor Envio settings it needs to quote', () => {
  const api = fs.readFileSync(path.join(__dirname, '..', 'api', 'orders.js'), 'utf8');
  for (const name of ['MELHOR_ENVIO_CEP_ORIGEM', 'MELHOR_ENVIO_CLIENT_ID', 'MELHOR_ENVIO_CLIENT_SECRET']) assert.ok(api.includes(name), name);
  assert.match(api, /fetchImpl: fetch/);
});
