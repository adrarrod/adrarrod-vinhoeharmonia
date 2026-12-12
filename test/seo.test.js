// test/seo.test.js — o site responde pelo domínio próprio: é o endereço que o
// Google e as redes sociais precisam ver.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DOMAIN = 'https://www.vinhoeharmonia.com.br';
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));

test('no page points to the old vercel.app address anymore', () => {
  for (const page of PAGES) assert.doesNotMatch(read(page), /vinho-harmonia\.vercel\.app/, page);
});

test('the public pages declare their own address on the store domain', () => {
  const expected = {
    'index.html': `${DOMAIN}/`,
    'blog.html': `${DOMAIN}/blog.html`,
    'clube.html': `${DOMAIN}/clube.html`,
    'harmonizacao.html': `${DOMAIN}/harmonizacao.html`
  };
  for (const [page, url] of Object.entries(expected)) {
    assert.ok(read(page).includes(`<link rel="canonical" href="${url}">`), page);
  }
});

test('sharing the home shows the domain address and image', () => {
  const html = read('index.html');
  assert.ok(html.includes(`<meta property="og:url" content="${DOMAIN}/">`));
  assert.match(html, new RegExp(`property="og:image" content="${DOMAIN}/img/[^"]+\\.jpg"`));
  assert.match(html, new RegExp(`name="twitter:image" content="${DOMAIN}/img/[^"]+\\.jpg"`));
  assert.match(html, new RegExp(`"url": "${DOMAIN}/"`));
});

test('robots.txt lets the store be found, keeps private pages out and points to the sitemap', () => {
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.doesNotMatch(robots, /^Disallow: \/$/m, 'must not block the whole site');
  for (const p of ['/admin.html', '/area-assinante.html', '/questionario.html', '/api/']) {
    assert.ok(robots.includes(`Disallow: ${p}`), p);
  }
  assert.ok(robots.includes(`Sitemap: ${DOMAIN}/sitemap.xml`));
});

test('sitemap.xml lists only public pages that exist, on the store domain', () => {
  const urls = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(urls, ['/', '/harmonizacao.html', '/blog.html', '/clube.html', '/termos.html', '/privacidade.html'].map((p) => DOMAIN + p));
  for (const url of urls) {
    const file = url.slice(DOMAIN.length + 1) || 'index.html';
    assert.ok(fs.existsSync(path.join(ROOT, file)), file);
  }
});

// O domínio sem o "e" (vinhoharmonia.com.br) não existe: mensagem enviada para
// ele não chega a ninguém. Os Termos e a Política já usam o endereço com "e".
test('the contact e-mail shown on the pages is on the domain that exists', () => {
  for (const page of PAGES) {
    const footer = /<footer[\s\S]*?<\/footer>/.exec(read(page));
    if (!footer) continue;
    assert.doesNotMatch(footer[0], /@vinhoharmonia\.com\.br/, page);
  }
  assert.doesNotMatch(read('clube.html'), /@vinhoharmonia\.com\.br/);
  assert.match(read('index.html'), /<br>contato@vinhoeharmonia\.com\.br<\/p>/);
});

test('the PIX key shown and copied is the one the owner confirmed, typed with a plain @', () => {
  const KEY = 'contato@vinhoeharmonia.com.br'; // confirmada pelo dono; só ele sabe a chave do banco
  assert.ok(read('js/store.js').includes(`var PIX_KEY = '${KEY}';`), 'js/store.js');
  for (const id of ['pix-key', 'cf-pix-key']) {
    assert.ok(read('index.html').includes(`id="${id}">${KEY}</span>`), id);
  }
  assert.match(KEY, /^[\x21-\x7e]+$/, 'only plain keyboard characters, or the bank will not find it');
});

test('the address without the "e" is gone from everything the store shows or sends', () => {
  const files = PAGES.concat(['js/store.js', 'lib/freight.js', '.env.example', 'PUBLICAR.md']);
  for (const file of files) assert.doesNotMatch(read(file), /@vinhoharmonia\.com\.br/, file);
});
