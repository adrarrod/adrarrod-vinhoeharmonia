// test/freight.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { quoteFreight } = require('../lib/freight.js');

function fakeDb(accessToken) {
  return {
    async getMelhorEnvioTokens() {
      return accessToken ? { access_token: accessToken, refresh_token: 'RT', expires_at: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString() } : null;
    },
    async saveMelhorEnvioTokens() {}
  };
}

test('falls back to flat-rate rule when Melhor Envio CEP de origem is missing', async () => {
  const deps = { fetchImpl: async () => { throw new Error('should not be called'); }, env: {}, execute: async () => ({ rows: [] }), db: fakeDb('tok') };
  const result = await quoteFreight(deps, { cep: '01000-000', subtotal: 100 });
  assert.deepEqual(result, { cost: 15, free: false, source: 'fallback' });
});

test('fallback is free above the R$150 threshold', async () => {
  const deps = { fetchImpl: async () => { throw new Error('should not be called'); }, env: {}, execute: async () => ({ rows: [] }), db: fakeDb('tok') };
  const result = await quoteFreight(deps, { cep: '01000-000', subtotal: 200 });
  assert.deepEqual(result, { cost: 0, free: true, source: 'fallback' });
});

test('falls back when Melhor Envio has never been connected (no stored token)', async () => {
  const deps = {
    env: { MELHOR_ENVIO_CEP_ORIGEM: '01000-000' },
    fetchImpl: async () => { throw new Error('should not be called'); },
    execute: async () => ({ rows: [] }),
    db: fakeDb(null)
  };
  const result = await quoteFreight(deps, { cep: '20000-000', subtotal: 100 });
  assert.deepEqual(result, { cost: 15, free: false, source: 'fallback' });
});

test('calls Melhor Envio when connected and returns the cheapest quoted service', async () => {
  const calls = [];
  const deps = {
    env: { MELHOR_ENVIO_CEP_ORIGEM: '01000-000' },
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        json: async () => ([{ price: '22.50', error: null }, { price: '18.00', error: null }])
      };
    },
    execute: async () => ({ rows: [] }),
    db: fakeDb('tok')
  };
  const result = await quoteFreight(deps, { cep: '20000-000', subtotal: 100 });
  assert.equal(result.cost, 18);
  assert.equal(result.free, false);
  assert.equal(result.source, 'melhor-envio');
  assert.equal(calls[0].url, 'https://melhorenvio.com.br/api/v2/me/shipment/calculate');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer tok');
  assert.ok(calls[0].opts.headers['User-Agent']);
});

test('prefers custom_price over price when both are present', async () => {
  const deps = {
    env: { MELHOR_ENVIO_CEP_ORIGEM: '01000-000' },
    fetchImpl: async () => ({ ok: true, json: async () => ([{ price: '99.00', custom_price: '19.90', error: null }]) }),
    execute: async () => ({ rows: [] }),
    db: fakeDb('tok')
  };
  const result = await quoteFreight(deps, { cep: '20000-000', subtotal: 100 });
  assert.equal(result.cost, 19.9);
});

test('overrides Melhor Envio price with free shipping above R$150', async () => {
  const deps = {
    env: { MELHOR_ENVIO_CEP_ORIGEM: '01000-000' },
    fetchImpl: async () => ({ ok: true, json: async () => ([{ price: '22.50', error: null }]) }),
    execute: async () => ({ rows: [] }),
    db: fakeDb('tok')
  };
  const result = await quoteFreight(deps, { cep: '20000-000', subtotal: 200 });
  assert.deepEqual(result, { cost: 0, free: true, source: 'melhor-envio' });
});

test('falls back gracefully if the Melhor Envio call fails', async () => {
  const deps = {
    env: { MELHOR_ENVIO_CEP_ORIGEM: '01000-000' },
    fetchImpl: async () => { throw new Error('network down'); },
    execute: async () => ({ rows: [] }),
    db: fakeDb('tok')
  };
  const result = await quoteFreight(deps, { cep: '20000-000', subtotal: 100 });
  assert.deepEqual(result, { cost: 15, free: false, source: 'fallback' });
});

// Sem registro, o frete caía no valor fixo e ninguém sabia por quê.
function quoteWithLog(env, token, response) {
  const lines = [];
  const deps = {
    env, execute: async () => ({ rows: [] }), db: fakeDb(token),
    fetchImpl: async () => response,
    log: (message) => lines.push(message)
  };
  return quoteFreight(deps, { cep: '01310-100', subtotal: 100 }).then((result) => ({ result, lines }));
}

test('the reason for the flat-rate fallback is logged: origin CEP missing', async () => {
  const { lines } = await quoteWithLog({}, 'tok');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /MELHOR_ENVIO_CEP_ORIGEM/);
});

test('the reason is logged when Melhor Envio is not connected', async () => {
  const { lines } = await quoteWithLog({ MELHOR_ENVIO_CEP_ORIGEM: '01000-000' }, null);
  assert.match(lines.join(' '), /not connected|no valid token/i);
});

test('the reason is logged when Melhor Envio answers with an error, without leaking the token', async () => {
  const { result, lines } = await quoteWithLog({ MELHOR_ENVIO_CEP_ORIGEM: '01000-000' }, 'SECRET-TOKEN', { ok: false, status: 401, json: async () => ({}) });
  assert.equal(result.source, 'fallback');
  assert.match(lines.join(' '), /melhor envio http 401/);
  assert.doesNotMatch(lines.join(' '), /SECRET-TOKEN/);
});

test('nothing is logged when the quote works', async () => {
  const ok = { ok: true, json: async () => [{ price: '22.10' }] };
  const { result, lines } = await quoteWithLog({ MELHOR_ENVIO_CEP_ORIGEM: '01000-000' }, 'tok', ok);
  assert.equal(result.source, 'melhor-envio');
  assert.deepEqual(lines, []);
});

// Regra do dono: 1 kg por garrafa, sempre na caixa padrão de 6 garrafas; acima
// de 6, mais de uma caixa. As medidas são provisórias até ele informar as dele.
function quoteBottles(bottles, { subtotal = 100, answer } = {}) {
  const sent = [];
  const deps = {
    env: { MELHOR_ENVIO_CEP_ORIGEM: '01000-000' }, execute: async () => ({ rows: [] }), db: fakeDb('tok'), log: () => {},
    fetchImpl: async (url, opts) => {
      const box = JSON.parse(opts.body).products[0];
      sent.push(box);
      // por padrão: transportadora 1 custa 10 + peso, transportadora 2 custa 30
      const quotes = answer ? answer(box) : [{ id: 1, price: String(10 + box.weight) }, { id: 2, price: '30' }];
      return { ok: true, json: async () => quotes };
    }
  };
  return quoteFreight(deps, { cep: '20000-000', subtotal, bottles }).then((result) => ({ result, sent }));
}

test('one bottle is quoted as 1 kg in the standard six-bottle box', async () => {
  const { sent } = await quoteBottles(1);
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].width, sent[0].height, sent[0].length], [27, 33, 18]);
  assert.equal(sent[0].weight, 1);
  assert.equal(sent[0].insurance_value, 100);
  assert.equal(sent[0].quantity, 1);
});

test('the weight is 1 kg for each bottle, in the same box up to six', async () => {
  for (const n of [2, 3, 5, 6]) {
    const { sent, result } = await quoteBottles(n);
    assert.equal(sent.length, 1, `${n} bottles`);
    assert.equal(sent[0].weight, n);
    assert.deepEqual([sent[0].width, sent[0].height, sent[0].length], [27, 33, 18]);
    assert.equal(result.cost, 10 + n);
  }
});

test('more than six bottles go in more than one box, never above 6 kg each, and the boxes are added up', async () => {
  const { sent, result } = await quoteBottles(8);
  assert.deepEqual(sent.map((b) => b.weight), [6, 2]);
  assert.deepEqual(sent.map((b) => b.insurance_value), [75, 25]);
  assert.equal(result.cost, 16 + 12);
});

test('two full boxes and a partial one: the full box is quoted once and counted twice', async () => {
  const { sent, result } = await quoteBottles(14, { subtotal: 140 });
  assert.deepEqual(sent.map((b) => b.weight), [6, 2]);
  assert.equal(result.cost, 2 * 16 + 12);
});

test('all boxes go by the same carrier: the cheapest total, not the cheapest of each box', async () => {
  // caixa cheia: A=20 B=25 | caixa parcial: A=30 B=10 -> A=50, B=35
  const answer = (box) => (box.weight === 6
    ? [{ id: 'A', price: '20' }, { id: 'B', price: '25' }]
    : [{ id: 'A', price: '30' }, { id: 'B', price: '10' }]);
  const { result } = await quoteBottles(7, { answer });
  assert.equal(result.cost, 35);
});

test('a carrier that cannot take one of the boxes is left out', async () => {
  const answer = (box) => (box.weight === 6
    ? [{ id: 'A', price: '20' }, { id: 'B', price: '25' }]
    : [{ id: 'A', error: 'not available' }, { id: 'B', price: '10' }]);
  const { result } = await quoteBottles(7, { answer });
  assert.equal(result.cost, 35);
  assert.equal(result.source, 'melhor-envio');
});

test('without a valid bottle count the quote assumes one bottle', async () => {
  for (const n of [undefined, 0, -3, 2.5, '4']) {
    const { sent } = await quoteBottles(n);
    assert.deepEqual(sent.map((b) => b.weight), [1], String(n));
  }
});
