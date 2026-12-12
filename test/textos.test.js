// test/textos.test.js — "harmoniza" só fala de comida.
// Os blocos que sugerem OUTROS VINHOS (na janela do vinho e no carrinho) diziam
// "Harmoniza bem com", o que faz pensar em prato. Agora dizem o que são.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const INDEX = read('index.html');

// Texto do <h3> que abre o bloco com o id dado.
function heading(blockId) {
  const m = new RegExp(`id="${blockId}"[^>]*>\\s*<h3>([^<]*)</h3>`).exec(INDEX);
  assert.ok(m, `block ${blockId} not found`);
  return m[1].trim();
}

test('the popup suggests similar wines and says so', () => {
  assert.equal(heading('pm-pairings'), 'Vinhos parecidos');
});

test('the cart suggests wines the customer may like and says so', () => {
  assert.equal(heading('cross-sell'), 'Você também pode gostar');
});

test('"Harmoniza bem com" is gone: no wine suggestion is presented as a food pairing', () => {
  for (const file of ['index.html', 'js/store.js', 'js/area-assinante.js', 'clube.html']) {
    assert.doesNotMatch(read(file), /Harmoniza bem com/i, file);
  }
});

test('the food pairings keep their label: "Harmoniza com" next to the dish icons', () => {
  assert.match(INDEX, /<span class="food-pairings-label">Harmoniza com<\/span>/);
  assert.match(read('js/area-assinante.js'), /food-pairings-label">Harmoniza com</);
});
