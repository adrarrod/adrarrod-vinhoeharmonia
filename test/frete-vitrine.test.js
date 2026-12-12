// test/frete-vitrine.test.js — a loja pede o frete certo para o carrinho atual.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mockReq, mockRes } = require('./helpers/http-mocks.js');
const { createFreightHandler } = require('../lib/handlers/freight.js');

const STORE = fs.readFileSync(path.join(__dirname, '..', 'js', 'store.js'), 'utf8').replace(/\r\n/g, '\n');

// Corpo de uma função declarada no nível do arquivo (2 espaços de recuo).
function body(name) {
  const m = new RegExp(`\\n  function ${name}\\([^)]*\\) \\{\\n([\\s\\S]*?)\\n  \\}\\n`).exec(STORE);
  assert.ok(m, `function ${name} not found`);
  return m[1];
}

test('the store tells the server how many bottles are in the cart', () => {
  assert.match(body('quoteFreight'), /bottles: cartCount\(\)/);
});

test('an answer for an older cart is ignored', () => {
  assert.match(body('quoteFreight'), /request !== freightRequest/);
});

test('opening the checkout with a CEP already filled quotes it', () => {
  assert.match(body('openCheckout'), /quoteFreight\(\)/);
});

test('changing the cart while the checkout is open quotes again', () => {
  assert.match(body('afterCartChange'), /checkout-sheet[\s\S]*quoteFreight\(\)/);
});

test('the server passes the number of bottles on to Melhor Envio', async () => {
  const weights = [];
  const handler = createFreightHandler({
    env: { MELHOR_ENVIO_CEP_ORIGEM: '01000-000' },
    execute: async () => ({ rows: [] }),
    db: { async getMelhorEnvioTokens() { return { access_token: 'tok', refresh_token: 'r', expires_at: new Date(Date.now() + 9e8).toISOString() }; } },
    fetchImpl: async (url, opts) => {
      weights.push(JSON.parse(opts.body).products[0].weight);
      return { ok: true, json: async () => [{ id: 1, price: '20' }] };
    }
  });
  const res = mockRes();
  await handler(mockReq({ method: 'POST', body: { cep: '01310-100', subtotal: 100, bottles: 3 } }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(weights, [3]);
});
