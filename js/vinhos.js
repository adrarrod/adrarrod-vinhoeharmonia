// js/vinhos.js — regras do cadastro de vinhos, usadas pela tela de administração
// e pelo servidor: o que é um vinho válido, como nasce o código dele e como sai a
// planilha para baixar. Os tipos de prato vêm de js/catalog.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./catalog.js'));
  } else {
    root.Vinhos = factory(root.Catalog);
  }
})(typeof self !== 'undefined' ? self : this, function (Catalog) {
  const CATEGORIES = ['Tinto', 'Branco', 'Rosé', 'Espumante', 'Sobremesa'];
  const MAX_PAIRINGS = 3;
  const MAX_PRICE = 10000;
  const MAX_ABV = 30;

  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

  // "57,64", "R$ 1.234,50" ou "57.64". Qualquer outra coisa vira NaN.
  function parseNumber(value) {
    if (typeof value === 'number') return value;
    let s = String(value == null ? '' : value).replace(/R\$|\s/g, '');
    if (s.indexOf(',') !== -1) s = s.replace(/\./g, '').replace(',', '.');
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }

  function slugify(name) {
    return String(name == null ? '' : name)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
  }

  const text = (value) => (typeof value === 'string' ? value.trim() : '');

  // { errors: [nomes dos campos], wine } — `wine` só vale quando errors é vazio.
  function validate(input) {
    const data = input && typeof input === 'object' ? input : {};
    const errors = [];
    const required = (field, max) => {
      const value = text(data[field]);
      if (!value || value.length > max) errors.push(field);
      return value;
    };

    const name = required('name', 120);
    const category = text(data.category);
    if (CATEGORIES.indexOf(category) === -1) errors.push('category');
    const price = round2(parseNumber(data.price));
    if (!(price > 0 && price <= MAX_PRICE)) errors.push('price');
    const country = required('country', 60);
    const grape = required('grape', 80);
    const abv = parseNumber(data.abv);
    if (!(abv >= 0 && abv <= MAX_ABV)) errors.push('abv');
    const description = text(data.description);
    if (description.length > 2000) errors.push('description');
    const pairings = Array.isArray(data.pairings) ? [...new Set(data.pairings)] : [];
    if (pairings.length > MAX_PAIRINGS || pairings.some((p) => Catalog.PAIRINGS.indexOf(p) === -1)) errors.push('pairings');

    return { errors, wine: { name, category, price, country, grape, abv, description, pairings, hidden: data.hidden === true } };
  }

  // Célula de planilha: texto que começa com = + - @ viraria fórmula no Excel.
  function cell(value) {
    let s = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[;"\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  // Mesmas colunas da planilha antiga, no formato que o Excel em português abre
  // direto: BOM (acentos), ";" e CRLF.
  function toCsv(wines, stock) {
    const header = ['Nome Vinho', 'Categoria', 'Preço', 'País', 'Uva', 'Estoque', 'Teor', 'Descrição',
      'Harmonização 1', 'Harmonização 2', 'Harmonização 3', 'Na loja'];
    const lines = [header].concat(wines.map((w) => {
      const pairings = w.pairings || [];
      return [
        w.name, w.category, Number(w.price).toFixed(2).replace('.', ','), w.country, w.grape,
        stock && typeof stock[w.slug] === 'number' ? stock[w.slug] : '',
        typeof w.abv === 'number' ? String(w.abv).replace('.', ',') : '', w.description,
        pairings[0] || '', pairings[1] || '', pairings[2] || '', w.hidden ? 'Oculto' : 'Sim'
      ];
    }));
    return '﻿' + lines.map((line) => line.map(cell).join(';')).join('\r\n') + '\r\n';
  }

  return { CATEGORIES, MAX_PAIRINGS, parseNumber, slugify, validate, toCsv };
});
