// test/orders-service.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const svc = require('../lib/orders-service.js');
const stock = require('../lib/stock-service.js');

// Executor falso de um banco saudável: estoque sempre suficiente para a baixa.
function healthyExecute(calls = [], orderId = 7) {
  return async (text, params) => {
    calls.push({ text, params });
    if (text.startsWith('INSERT INTO orders')) return { rows: [{ id: orderId }] };
    if (text.startsWith('UPDATE stock')) return { rows: [{ quantity: 0 }] };
    return { rows: [] };
  };
}

function validPayload(overrides = {}) {
  return {
    customer: { fullName: 'Maria Silva', birthDate: '1990-05-20', cpf: '111.222.333-44', phone: '11987654321', email: 'maria@example.com' },
    delivery: { type: 'delivery', address: { street: 'Rua A', number: '10', complement: '', cep: '01000-000', neighborhood: 'Centro', city: 'São Paulo', state: 'SP' }, freightCost: 15 },
    items: [{ slug: 'porta-6', name: 'Porta 6', price: 57.1, qty: 2 }],
    couponCode: null,
    paymentMethod: 'pix',
    ...overrides
  };
}

test('isAdult is true at exactly 18 and false the day before', () => {
  assert.equal(svc.isAdult('2008-08-22', new Date('2026-08-22')), true);
  assert.equal(svc.isAdult('2008-08-23', new Date('2026-08-22')), false);
});

test('validateOrderPayload accepts a well-formed payload', () => {
  const { valid, errors } = svc.validateOrderPayload(validPayload());
  assert.equal(valid, true);
  assert.deepEqual(errors, []);
});

test('validateOrderPayload rejects missing required customer fields', () => {
  const payload = validPayload({ customer: { fullName: '', birthDate: '1990-05-20', cpf: '', phone: '11987654321', email: 'maria@example.com' } });
  const { valid, errors } = svc.validateOrderPayload(payload);
  assert.equal(valid, false);
  assert.ok(errors.includes('fullName'));
  assert.ok(errors.includes('cpf'));
});

test('validateOrderPayload rejects underage birth dates', () => {
  const payload = validPayload({ customer: { ...validPayload().customer, birthDate: '2015-01-01' } });
  const { valid, errors } = svc.validateOrderPayload(payload);
  assert.equal(valid, false);
  assert.ok(errors.includes('birthDate'));
});

test('validateOrderPayload rejects any delivery type other than delivery (loja só faz envios)', () => {
  const pickup = validPayload({ delivery: { type: 'pickup', address: null, freightCost: 0 } });
  const { valid, errors } = svc.validateOrderPayload(pickup);
  assert.equal(valid, false);
  assert.ok(errors.includes('deliveryType'));

  const missingAddress = validPayload({ delivery: { type: 'delivery', address: { street: '', number: '', complement: '', cep: '', neighborhood: '', city: '', state: '' }, freightCost: 15 } });
  assert.equal(svc.validateOrderPayload(missingAddress).valid, false);
});

test('validateOrderPayload rejects an empty cart', () => {
  const payload = validPayload({ items: [] });
  const { valid, errors } = svc.validateOrderPayload(payload);
  assert.equal(valid, false);
  assert.ok(errors.includes('items'));
});

// Cada uma dessas quantidades falsificadas distorce o total gravado; nenhuma
// pode chegar a computeTotals/insertOrder.
const BAD_QTIES = [
  ['fracionária (0.5 = 50% de desconto)', 0.5],
  ['ausente', undefined],
  ['não numérica', '2'],
  ['negativa', -1],
  ['acima do limite de 99', 100]
];

for (const [label, qty] of BAD_QTIES) {
  test(`validateOrderPayload rejects an item with qty ${label}`, () => {
    const item = { slug: 'porta-6', name: 'Porta 6', price: 57.1 };
    if (qty !== undefined) item.qty = qty;
    const { valid, errors } = svc.validateOrderPayload(validPayload({ items: [item] }));
    assert.equal(valid, false);
    assert.ok(errors.includes('items'));
  });

  test(`createOrder rejects qty ${label} without touching the db`, async () => {
    let called = false;
    const execute = async () => { called = true; return { rows: [] }; };
    const item = { slug: 'porta-6', name: 'Porta 6', price: 57.1 };
    if (qty !== undefined) item.qty = qty;
    await assert.rejects(() => svc.createOrder({ execute }, validPayload({ items: [item] })), svc.ValidationError);
    assert.equal(called, false);
  });
}

test('validateOrderPayload accepts qty at both ends of the allowed range', () => {
  assert.equal(svc.MAX_QTY_PER_ITEM, 99);
  for (const qty of [1, svc.MAX_QTY_PER_ITEM]) {
    const payload = validPayload({ items: [{ slug: 'porta-6', name: 'Porta 6', price: 57.1, qty }] });
    assert.equal(svc.validateOrderPayload(payload).valid, true);
  }
});

test('validateOrderPayload rejects a negative freight cost', () => {
  const payload = validPayload({
    delivery: { ...validPayload().delivery, freightCost: -50 }
  });
  const { valid, errors } = svc.validateOrderPayload(payload);
  assert.equal(valid, false);
  assert.ok(errors.includes('freightCost'));
});

test('validateOrderPayload rejects a non-numeric or missing freight cost on delivery', () => {
  for (const freightCost of ['15', NaN, null]) {
    const payload = validPayload({ delivery: { ...validPayload().delivery, freightCost } });
    const { valid, errors } = svc.validateOrderPayload(payload);
    assert.equal(valid, false);
    assert.ok(errors.includes('freightCost'));
  }

  const omitted = validPayload();
  delete omitted.delivery.freightCost;
  assert.equal(svc.validateOrderPayload(omitted).valid, false);
});

test('createOrder rejects a negative freight cost without touching the db', async () => {
  let called = false;
  const execute = async () => { called = true; return { rows: [] }; };
  const payload = validPayload({ delivery: { ...validPayload().delivery, freightCost: -50 } });
  await assert.rejects(() => svc.createOrder({ execute }, payload), svc.ValidationError);
  assert.equal(called, false);
});

test('createOrder validates, computes totals, persists via deps.execute, returns totals + id', async () => {
  const calls = [];
  const execute = healthyExecute(calls, 7);
  const result = await svc.createOrder({ execute }, validPayload());
  assert.equal(result.id, 7);
  assert.equal(result.subtotal, 114.2);
  assert.equal(result.freight, 15);
  assert.equal(result.total, 129.2);
  assert.ok(calls.some((c) => c.text.startsWith('INSERT INTO orders')));
});

test('createOrder ensures the schema exists before inserting', async () => {
  const calls = [];
  const execute = healthyExecute(calls, 7);
  await svc.createOrder({ execute }, validPayload());
  const created = calls.findIndex((c) => /CREATE TABLE IF NOT EXISTS orders/.test(c.text));
  assert.ok(created >= 0 && created < calls.findIndex((c) => c.text.startsWith('INSERT INTO orders')));
});

test('listOrdersForAdmin ensures the schema exists before selecting', async () => {
  const calls = [];
  const execute = async (text, params) => {
    calls.push({ text, params });
    return { rows: [] };
  };
  await svc.listOrdersForAdmin({ execute });
  assert.match(calls[0].text, /CREATE TABLE IF NOT EXISTS orders/);
  assert.match(calls[1].text, /ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_discount/);
  assert.match(calls[calls.length - 1].text, /SELECT \* FROM orders/);
});

test('createOrder ignores a forged item price and charges the catalog price', async () => {
  const calls = [];
  const execute = healthyExecute(calls, 1);
  // Porta 6 custa R$57,10 no catálogo; o cliente tenta pagar R$0,01.
  const payload = validPayload({
    items: [{ slug: 'porta-6', name: 'Grátis', price: 0.01, qty: 2 }]
  });
  const result = await svc.createOrder({ execute }, payload);
  assert.equal(result.subtotal, 114.2);
  // subtotal (114.20) + frete (15, do validPayload default) = 129.20
  assert.equal(result.total, 129.2);

  const insert = calls.find((c) => c.text.startsWith('INSERT INTO orders'));
  const storedItems = JSON.parse(insert.params[9]);
  assert.equal(storedItems[0].price, 57.1);
  assert.equal(storedItems[0].name, 'Porta 6');
});

test('createOrder rejects an item whose slug is not in the catalog', async () => {
  // Os vinhos do painel são lidos (pode ser um deles), mas nada é gravado.
  const texts = [];
  const execute = async (text) => { texts.push(text); return { rows: [] }; };
  const payload = validPayload({ items: [{ slug: 'vinho-inventado', name: 'X', price: 1, qty: 1 }] });

  const { valid, errors } = svc.validateOrderPayload(payload);
  assert.equal(valid, false);
  assert.ok(errors.includes('items'));

  await assert.rejects(() => svc.createOrder({ execute }, payload), svc.ValidationError);
  assert.ok(!texts.some((t) => /^(INSERT|UPDATE)/.test(t)));
});

test('createOrder throws ValidationError and never calls execute for an invalid payload', async () => {
  let called = false;
  const execute = async () => { called = true; return { rows: [] }; };
  await assert.rejects(() => svc.createOrder({ execute }, validPayload({ items: [] })), svc.ValidationError);
  assert.equal(called, false);
});

test('createOrder applies free shipping once subtotal crosses R$150', async () => {
  const execute = healthyExecute([], 1);
  const payload = validPayload({ items: [{ slug: 'porta-6', name: 'Porta 6', price: 57.1, qty: 3 }] }); // subtotal 171.30
  const result = await svc.createOrder({ execute }, payload);
  assert.equal(result.subtotal, 171.3);
  assert.equal(result.freight, 0);
});

// --- estoque ---

test('createOrder takes the stock of every item before it writes the order', async () => {
  const calls = [];
  const execute = healthyExecute(calls, 7);
  await svc.createOrder({ execute }, validPayload());
  const reserve = calls.findIndex((c) => c.text.startsWith('UPDATE stock'));
  const insert = calls.findIndex((c) => c.text.startsWith('INSERT INTO orders'));
  assert.ok(reserve >= 0 && reserve < insert);
  assert.deepEqual(calls[reserve].params, ['porta-6', 2]);
});

test('createOrder refuses an order that asks for more than the stock and never writes it', async () => {
  const calls = [];
  const execute = async (text, params) => {
    calls.push({ text, params });
    if (text.startsWith('UPDATE stock')) return { rows: [] }; // sem saldo
    if (text.startsWith('SELECT slug, quantity FROM stock')) return { rows: [{ slug: 'porta-6', quantity: 1 }] };
    return { rows: [] };
  };
  await assert.rejects(
    () => svc.createOrder({ execute }, validPayload()),
    (err) => {
      assert.ok(err instanceof stock.OutOfStockError);
      assert.deepEqual(err.items, [{ slug: 'porta-6', name: 'Porta 6', available: 1 }]);
      return true;
    }
  );
  assert.equal(calls.some((c) => c.text.startsWith('INSERT INTO orders')), false);
});

test('createOrder gives the stock back when writing the order fails', async () => {
  const calls = [];
  const execute = async (text, params) => {
    calls.push({ text, params });
    if (text.startsWith('INSERT INTO orders')) throw new Error('connection lost');
    if (text.startsWith('UPDATE stock SET quantity = quantity - ')) return { rows: [{ quantity: 0 }] };
    return { rows: [] };
  };
  await assert.rejects(() => svc.createOrder({ execute }, validPayload()), /connection lost/);
  const release = calls.find((c) => c.text.startsWith('UPDATE stock SET quantity = quantity + '));
  assert.ok(release, 'stock was not released');
  assert.deepEqual(release.params, ['porta-6', 2]);
});

test('listOrdersForAdmin delegates to db.listOrders', async () => {
  const execute = async (text) => {
    if (text.includes('CREATE TABLE') || text.startsWith('ALTER TABLE orders')) return { rows: [] };
    assert.match(text, /SELECT \* FROM orders/);
    return { rows: [{ id: 1 }] };
  };
  const orders = await svc.listOrdersForAdmin({ execute });
  assert.deepEqual(orders, [{ id: 1 }]);
});

test('getOrderForPayment delegates to db.getOrderById', async () => {
  const execute = async (text, params) => {
    assert.match(text, /SELECT \* FROM orders WHERE id = \$1/);
    assert.deepEqual(params, [7]);
    return { rows: [{ id: 7, total: '129.20' }] };
  };
  const order = await svc.getOrderForPayment({ execute }, 7);
  assert.deepEqual(order, { id: 7, total: '129.20' });
});

test('getOrderForPayment returns null when the order does not exist', async () => {
  const execute = async () => ({ rows: [] });
  assert.equal(await svc.getOrderForPayment({ execute }, 123), null);
});

test('setOrderStatus delegates to db.updateOrderStatus', async () => {
  const execute = async (text, params) => {
    assert.match(text, /UPDATE orders SET status/);
    assert.deepEqual(params, ['pago', 5]);
    return { rows: [] };
  };
  await svc.setOrderStatus({ execute }, 5, 'pago');
});

// --- Black Friday: o servidor aplica o desconto, e só com a promoção ligada ---

// Banco falso com o interruptor da promoção no estado dado.
function executeWithPromo(state, calls = [], orderId = 9) {
  return async (text, params) => {
    calls.push({ text, params });
    if (text.startsWith('SELECT value FROM settings')) return { rows: state === null ? [] : [{ value: state }] };
    if (text.startsWith('INSERT INTO orders')) return { rows: [{ id: orderId }] };
    if (text.startsWith('UPDATE stock')) return { rows: [{ quantity: 0 }] };
    return { rows: [] };
  };
}
const monte = (qty, price = 91.32) => ({ slug: 'vezzani-montepulciano', name: 'Vezzani Montepulciano', price, qty });

test('with the promotion on, a PIX order is charged the PIX price of the promotional wines', async () => {
  const calls = [];
  const result = await svc.createOrder({ execute: executeWithPromo('on', calls) }, validPayload({ items: [monte(3)], paymentMethod: 'pix' }));
  assert.equal(result.subtotal, 273.96);
  assert.equal(result.promoDiscount, 82.2);
  assert.equal(result.total, 191.76);
  const insert = calls.find((c) => c.text.startsWith('INSERT INTO orders'));
  assert.equal(insert.params[20], 82.2, 'the discount is saved with the order');
  assert.equal(insert.params[18], 191.76, 'the total saved is the discounted one');
});

test('with the promotion on, a card order gets the smaller card discount', async () => {
  const result = await svc.createOrder({ execute: executeWithPromo('on') }, validPayload({ items: [monte(3)], paymentMethod: 'card' }));
  assert.equal(result.promoDiscount, 68.49);
  assert.equal(result.total, 205.47);
});

test('with the promotion off, or never switched on, the same order pays the full price', async () => {
  for (const state of ['off', null]) {
    const result = await svc.createOrder({ execute: executeWithPromo(state) }, validPayload({ items: [monte(3)], paymentMethod: 'pix' }));
    assert.equal(result.promoDiscount, 0, String(state));
    assert.equal(result.total, 273.96, String(state));
  }
});

test('a forged price or discount from the browser changes nothing: the server uses its own', async () => {
  const forged = validPayload({ items: [{ ...monte(2, 0.01), promoDiscount: 999 }], paymentMethod: 'pix', promoDiscount: 999, total: 1 });
  const result = await svc.createOrder({ execute: executeWithPromo('on') }, forged);
  assert.equal(result.subtotal, 182.64);
  assert.equal(result.promoDiscount, 54.8);
  // 127,84 já com desconto: abaixo de R$ 150, então paga o frete do pedido (15).
  assert.equal(result.freight, 15);
  assert.equal(result.total, 142.84);
});

test('the coupon does not stack on promotional wines, and still works on the other wines of the order', async () => {
  const mixed = validPayload({ items: [monte(1), { slug: '3-autores', name: '3 Autores', price: 57.64, qty: 1 }], couponCode: 'PRIMEIRA10', paymentMethod: 'pix' });
  const result = await svc.createOrder({ execute: executeWithPromo('on') }, mixed);
  assert.equal(result.discount, 5.76);
  assert.equal(result.couponCode, 'PRIMEIRA10');
  const onlyPromo = await svc.createOrder({ execute: executeWithPromo('on') }, validPayload({ items: [monte(2)], couponCode: 'PRIMEIRA10', paymentMethod: 'pix' }));
  assert.equal(onlyPromo.discount, 0);
  assert.equal(onlyPromo.couponCode, null);
});

test('the promotion switch is read after the orders table is ensured, and a refused order never reads it', async () => {
  const calls = [];
  await svc.createOrder({ execute: executeWithPromo('on', calls) }, validPayload({ items: [monte(1)] }));
  const firstSetting = calls.findIndex((c) => /settings/.test(c.text));
  assert.ok(calls.findIndex((c) => /CREATE TABLE IF NOT EXISTS orders/.test(c.text)) < firstSetting);

  const untouched = [];
  await assert.rejects(() => svc.createOrder({ execute: executeWithPromo('on', untouched) }, validPayload({ items: [] })), svc.ValidationError);
  assert.equal(untouched.length, 0);
});
