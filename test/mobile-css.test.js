// test/mobile-css.test.js — como o site se comporta no celular.
// Estes problemas não aparecem no navegador do computador; o teste lê o CSS e as
// páginas para que um ajuste futuro não os traga de volta sem ninguém perceber.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CSS = fs.readFileSync(path.join(ROOT, 'css', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));

// Lê o CSS em uma lista de { selector, media, decls: [[propriedade, valor]] }.
function parse(css, media) {
  const rules = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) break;
    const head = css.slice(i, open).trim().replace(/\s+/g, ' ');
    let depth = 1;
    let j = open + 1;
    while (depth > 0 && j < css.length) {
      if (css[j] === '{') depth += 1;
      else if (css[j] === '}') depth -= 1;
      j += 1;
    }
    const body = css.slice(open + 1, j - 1);
    if (head.startsWith('@media')) {
      rules.push(...parse(body, head.slice('@media'.length).trim()));
    } else if (!head.startsWith('@')) {
      // url("data:...") tem ";" por dentro: tira antes de separar as declarações.
      const decls = body.replace(/url\("[^"]*"\)/g, 'url()').split(';')
        .map((d) => d.trim()).filter(Boolean)
        .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]);
      rules.push({ selector: head, media: media || '', decls });
    }
    i = j;
  }
  return rules;
}

const RULES = parse(CSS);
const MOUSE_ONLY = '(hover: hover) and (pointer: fine)';
const TOUCH = '(pointer: coarse)';

const valuesOf = (rule, prop) => rule.decls.filter((d) => d[0] === prop).map((d) => d[1]);
const rulesFor = (selector, media) => RULES.filter((r) => r.media === (media || '') && r.selector.split(',').map((s) => s.trim()).includes(selector));

function pixels(value) {
  const m = /^([\d.]+)(px|rem)$/.exec(value);
  if (!m) return null;
  return m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
}

test('the parser sees the stylesheet, including rules inside media queries', () => {
  assert.ok(RULES.length > 300);
  assert.ok(RULES.some((r) => r.media === '(max-width: 520px)'));
});

test('hover effects only apply to a real mouse, so nothing stays highlighted after a tap', () => {
  const hover = RULES.filter((r) => r.selector.includes(':hover'));
  assert.ok(hover.length >= 17);
  assert.deepEqual(hover.filter((r) => r.media !== MOUSE_ONLY).map((r) => r.selector), []);
});

test('the grey/blue tap flash of the browser is turned off', () => {
  assert.ok(rulesFor('html').some((r) => valuesOf(r, '-webkit-tap-highlight-color').includes('transparent')));
});

test('every kind of tappable control reacts while the finger is on it', () => {
  const rule = RULES.find((r) => !r.media && /^:where\(.*\):active$/.test(r.selector));
  assert.ok(rule, 'general :active rule missing');
  const targets = rule.selector.slice(':where('.length, -'):active'.length).split(',').map((s) => s.trim());
  for (const t of ['a', 'button', 'summary', '.pay-option', '.quiz-option']) assert.ok(targets.includes(t), `no press feedback for ${t}`);
  assert.ok(valuesOf(rule, 'opacity').length, 'the feedback must be visible');
});

test('every page lets iPhone Safari show the pressed state', () => {
  assert.ok(PAGES.length >= 9);
  for (const page of PAGES) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.match(html, /<body\b[^>]*\bontouchstart=""/, page);
  }
});

test('taps are not delayed waiting for a double-tap zoom', () => {
  for (const t of ['a', 'button', 'summary']) {
    assert.ok(rulesFor(t).some((r) => valuesOf(r, 'touch-action').includes('manipulation')), t);
  }
});

test('zoom with two fingers is never disabled', () => {
  for (const page of PAGES) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, page), 'utf8'), /user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i, page);
  }
});

test('form fields are at least 16px, so iPhone does not zoom the page when one is tapped', () => {
  for (const t of ['input', 'select', 'textarea']) {
    assert.ok(rulesFor(t).some((r) => valuesOf(r, 'font-size').includes('max(16px, 1em)')), t);
  }
  const fieldClasses = /(^|[\s,>+~])(input|select|textarea)\b|\.(filter-select|search-input)(?![\w-])/;
  for (const rule of RULES) {
    // só o último elemento do seletor é quem recebe o estilo
    const targetsField = rule.selector.split(',').some((s) => fieldClasses.test(' ' + s.trim().split(/\s+/).pop()));
    if (!targetsField) continue;
    for (const value of valuesOf(rule, 'font-size')) {
      if (value === 'max(16px, 1em)') continue;
      assert.ok(pixels(value) >= 16, `${rule.selector} sets ${value}`);
    }
  }
});

test('every height measured against the screen follows the visible area, not hidden behind the address bar', () => {
  let found = 0;
  for (const rule of RULES) {
    rule.decls.forEach(([prop, value], index) => {
      if (!/^[\d.]+vh$/.test(value)) return;
      found += 1;
      // linha seguinte: a mesma medida em dvh (a de vh fica para navegador antigo)
      assert.deepEqual(rule.decls[index + 1], [prop, value.replace('vh', 'dvh')], `${rule.selector} { ${prop}: ${value} }`);
    });
  }
  assert.ok(found >= 6);
});

test('the floating cart button, the notices and the end of the page stay above the iPhone home bar', () => {
  const inset = /env\(safe-area-inset-bottom, 0px\)/;
  for (const [selector, prop] of [['.cart-fab', 'bottom'], ['.toast', 'bottom'], ['main', 'padding-bottom']]) {
    const values = RULES.filter((r) => r.selector === selector).flatMap((r) => valuesOf(r, prop));
    assert.ok(values.length, `${selector} ${prop}`);
    for (const value of values) assert.match(value, inset, `${selector} { ${prop}: ${value} }`);
  }
});

test('on a touch screen the minus and plus buttons are big enough for a finger', () => {
  const rule = rulesFor('.stepper button', TOUCH)[0];
  assert.ok(rule, 'touch size for the stepper missing');
  assert.ok(pixels(valuesOf(rule, 'width')[0]) >= 40);
  assert.ok(pixels(valuesOf(rule, 'height')[0]) >= 40);
  assert.ok(rulesFor('.stepper button').some((r) => valuesOf(r, 'flex-shrink').includes('0')), 'must not be squeezed');
});

test('in a narrow card the Add button drops below the bigger stepper instead of being crushed', () => {
  assert.ok(rulesFor('.card-actions', TOUCH).some((r) => valuesOf(r, 'flex-wrap').includes('wrap')));
});

test('at the end of the store page the floating cart button does not cover the footer warnings', () => {
  // <main class="wrap"> perde o espaço do "main" para o .wrap, então quem reserva
  // o lugar do botão flutuante é o rodapé das páginas que têm o botão.
  const rule = rulesFor('body:has(.cart-fab) .site-footer')[0];
  assert.ok(rule, 'no room reserved under the footer');
  const m = /^calc\((\d+)px \+ env\(safe-area-inset-bottom, 0px\)\)$/.exec(valuesOf(rule, 'padding-bottom')[0] || '');
  assert.ok(m && Number(m[1]) >= 90, 'must clear the button (about 53px tall, 16px from the edge)');
});
