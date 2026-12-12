// test/cores.test.js — as fotos dos vinhos (fundo branco) não ofuscam o tema escuro.
// O branco puro em volta das garrafas ocupava mais de metade da tela do catálogo;
// agora a foto "se mistura" com um creme suave (mix-blend-mode: multiply), que
// deixa o branco da foto creme e quase não muda as cores da garrafa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'css', 'styles.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^@import .*$/gm, ''); // o endereço das fontes tem ";" dentro

// Declarações de todas as regras (fora de @media) cujo seletor é exatamente `selector`.
function declarations(selector) {
  const out = [];
  // (?<=^|\}) olha para trás sem "gastar" a chave anterior; sem isso, uma regra sim, outra não.
  const re = /(?<=^|\})\s*([^{}@]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(CSS))) {
    if (m[1].split(',').map((s) => s.trim()).includes(selector)) out.push(m[2]);
  }
  return out.join(';');
}

const has = (selector, declaration) => declarations(selector).replace(/\s+/g, ' ').includes(declaration);

test('the backdrop of wine photos is the sand color chosen by the owner, warm and clearly not white', () => {
  const m = /--photo-bg:\s*#([0-9a-f]{6})\s*;/i.exec(declarations(':root'));
  assert.ok(m, '--photo-bg missing');
  assert.equal(m[1].toLowerCase(), 'e0cdb8', 'areia média (escolhida em comparação com outros tons)');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  assert.ok(r >= g && g >= b, 'must be warm (red >= green >= blue)');
  assert.ok(r <= 235, 'too close to white: the change would not be noticed');
  assert.ok(b >= 150, 'too dark: dark bottles and labels would lose contrast');
});

test('the card photo sits on the cream backdrop and blends with it', () => {
  assert.ok(has('.card-photo', 'background: var(--photo-bg)'));
  assert.ok(has('.card-photo img', 'mix-blend-mode: multiply'));
});

test('the product popup photo gets the same treatment as the card photo', () => {
  assert.ok(has('.modal-head', 'background: var(--photo-bg)'));
  assert.ok(has('.modal-head img', 'mix-blend-mode: multiply'));
});
