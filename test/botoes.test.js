// test/botoes.test.js — as cores dos botões seguem uma regra só.
// Dourado = a ação principal (colocar no carrinho, finalizar, enviar o pedido).
// Contorno (btn-ghost) = ação secundária. O bordô fica para a estrutura da loja
// (abas, cabeçalho, botão flutuante do carrinho), e não para comprar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const SOURCES = { 'index.html': read('index.html'), 'js/store.js': read('js/store.js') };

// Todo <button> que leva o cliente a comprar: [arquivo, classes, texto].
function buyButtons() {
  const found = [];
  for (const [file, text] of Object.entries(SOURCES)) {
    for (const m of text.matchAll(/<button\b([^>]*)>([^<]*)</g)) {
      const attrs = m[1];
      const label = m[2].trim();
      const buys = /data-add|data-quick-add|id="pm-add"|btn-enviar/.test(attrs) ||
        /^(Adicionar|Adicionar ao carrinho|Finalizar pedido|Enviar pedido)$/.test(label);
      if (!buys) continue;
      found.push([file, (/class="([^"]*)"/.exec(attrs) || [, ''])[1], label || attrs.trim()]);
    }
  }
  return found;
}

test('the test really finds the buying buttons of the store', () => {
  const labels = buyButtons().map((b) => b[2]);
  assert.ok(labels.filter((l) => l === 'Adicionar').length >= 2, 'card and suggestion "Adicionar"');
  for (const wanted of ['Adicionar ao carrinho', 'Finalizar pedido', 'Enviar pedido']) {
    assert.ok(labels.includes(wanted), `${wanted} not found`);
  }
});

test('every button that puts a wine in the cart or closes the purchase is gold', () => {
  const notGold = buyButtons().filter(([, classes]) => !/\bbtn-gold\b/.test(classes));
  assert.deepEqual(notGold, [], 'buying buttons that are not gold');
});

test('no button is left in the plain wine-red style, which would break the rule', () => {
  for (const [file, text] of Object.entries(SOURCES)) {
    for (const m of text.matchAll(/class="([^"]*)"/g)) {
      const classes = m[1].split(/\s+/);
      if (!classes.includes('btn')) continue; // btn-repeat, btn-icon etc. têm estilo próprio
      assert.ok(classes.includes('btn-gold') || classes.includes('btn-ghost'),
        `${file}: class "${m[1]}" is a plain wine-red button; use btn-gold or btn-ghost`);
    }
  }
});
