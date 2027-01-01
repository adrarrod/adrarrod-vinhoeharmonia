// Regras do cadastro de vinho (usadas pela tela e pelo servidor).
const test = require('node:test');
const assert = require('node:assert/strict');
const Vinhos = require('../js/vinhos.js');

const base = (extra = {}) => ({
  name: '  Casa Nova Reserva ', category: 'Tinto', price: '57,64', country: 'Portugal', grape: 'Blend',
  abv: '13,5', description: ' Bom. ', pairings: ['Carnes', 'Pizza'], ...extra
});

test('a well-filled form becomes a clean wine', () => {
  const { errors, wine } = Vinhos.validate(base());
  assert.deepEqual(errors, []);
  assert.deepEqual(wine, {
    name: 'Casa Nova Reserva', category: 'Tinto', price: 57.64, country: 'Portugal', grape: 'Blend',
    abv: 13.5, description: 'Bom.', pairings: ['Carnes', 'Pizza'], hidden: false
  });
});

test('money is read the way people type it in Brazil', () => {
  assert.equal(Vinhos.parseNumber('57,64'), 57.64);
  assert.equal(Vinhos.parseNumber('57.64'), 57.64);
  assert.equal(Vinhos.parseNumber('R$ 1.234,50'), 1234.5);
  assert.equal(Vinhos.parseNumber(12), 12);
  assert.ok(Number.isNaN(Vinhos.parseNumber('')));
  assert.ok(Number.isNaN(Vinhos.parseNumber('abc')));
  assert.ok(Number.isNaN(Vinhos.parseNumber('1,2,3')));
});

test('each bad field is named', () => {
  const bad = Vinhos.validate({ name: ' ', category: 'Cerveja', price: '0', country: '', grape: '', abv: '', pairings: ['Xis'] });
  assert.deepEqual(bad.errors.sort(), ['abv', 'category', 'country', 'grape', 'name', 'pairings', 'price']);
});

test('at most three pairings', () => {
  assert.deepEqual(Vinhos.validate(base({ pairings: ['Carnes', 'Pizza', 'Massas', 'Queijos'] })).errors, ['pairings']);
});

test('the code of a new wine comes from its name, without accents', () => {
  assert.equal(Vinhos.slugify("  Château D'Água – Rosé  Nº 1 "), 'chateau-d-agua-rose-n-1');
  assert.equal(Vinhos.slugify('!!!'), '');
});

test('the spreadsheet download opens in Portuguese Excel and cannot run formulas', () => {
  const csv = Vinhos.toCsv([
    { slug: 'a', name: '=HACK()', category: 'Tinto', price: 57.6, country: 'Brasil', grape: 'Blend', abv: 13.5, description: 'um; dois "três"', pairings: ['Carnes'], hidden: true }
  ], { a: 4 });
  const [header, line] = csv.replace('﻿', '').split('\r\n');
  assert.ok(csv.startsWith('﻿'));
  assert.equal(header, 'Nome Vinho;Categoria;Preço;País;Uva;Estoque;Teor;Descrição;Harmonização 1;Harmonização 2;Harmonização 3;Na loja');
  assert.equal(line, "'=HACK();Tinto;57,60;Brasil;Blend;4;13,5;\"um; dois \"\"três\"\"\";Carnes;;;Oculto");
});
