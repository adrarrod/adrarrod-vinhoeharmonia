// lib/catalog-service.js — vinhos editados e cadastrados no painel. O banco guarda
// só o que mudou; o resto continua vindo de js/catalog.js (ver applyOverrides).
const Catalog = require('../js/catalog.js');
const Vinhos = require('../js/vinhos.js');
const stock = require('./stock-service.js');
const defaultDb = require('./db.js');

// A tela reduz a foto antes de enviar (900 px); isto é só o teto de segurança.
const MAX_IMAGE_BYTES = 600 * 1024;

class InvalidWineError extends Error {
  constructor(errors) {
    super(`Invalid wine: ${errors.join(', ')}`);
    this.name = 'InvalidWineError';
    this.errors = errors;
  }
}
class DuplicateWineError extends Error {}
class WineNotFoundError extends Error {}

const dbOf = (deps) => deps.db || defaultDb;

async function listOverrides(deps) {
  const db = dbOf(deps);
  let rows;
  try {
    rows = await db.listWines(deps.execute);
  } catch (err) {
    await db.ensureWinesSchema(deps.execute); // banco novo: a tabela ainda não existe
    rows = await db.listWines(deps.execute);
  }
  return rows.map((row) => Object.assign({}, row.data, { slug: row.slug }));
}

// Deixa o catálogo deste processo igual ao do banco. Chamar antes de qualquer
// regra que dependa de preço, nome ou de o vinho existir.
async function refresh(deps) {
  Catalog.applyOverrides(await listOverrides(deps));
}

// Devolve o base64 se for mesmo um JPEG de tamanho aceitável; senão, null.
function decodeImage(value) {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof value === 'string' ? value : '');
  if (!match) return null;
  const bytes = Buffer.from(match[1], 'base64');
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return isJpeg && bytes.length <= MAX_IMAGE_BYTES ? match[1] : null;
}

// Cria (sem `slug`) ou altera (com `slug`) um vinho. O código nunca muda depois
// de criado: pedidos, estoque e clube apontam para ele.
async function saveWine(deps, body) {
  const input = body && typeof body === 'object' ? body : {};
  const db = dbOf(deps);
  await db.ensureWinesSchema(deps.execute);
  await refresh(deps);

  const editing = typeof input.slug === 'string' && input.slug !== '';
  const current = editing ? Catalog.findBySlug(input.slug) : null;
  if (editing && !current) throw new WineNotFoundError();

  const { errors, wine } = Vinhos.validate(input);
  let photo = null;
  if (input.image) {
    photo = decodeImage(input.image);
    if (!photo) errors.push('image');
  } else if (!editing) {
    errors.push('image');
  }
  const quantity = editing ? 0 : Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > stock.MAX_STOCK) errors.push('quantity');
  if (errors.length) throw new InvalidWineError(errors);

  const nameKey = Vinhos.slugify(wine.name);
  if (!nameKey) throw new InvalidWineError(['name']);
  const slug = editing ? current.slug : nameKey;
  const renamed = !editing || Vinhos.slugify(current.name) !== nameKey;
  const taken = (!editing && Catalog.findBySlug(slug)) ||
    (renamed && Catalog.MENU.some((w) => w.slug !== slug && Vinhos.slugify(w.name) === nameKey));
  if (taken) throw new DuplicateWineError();

  let image = editing ? current.image : null;
  if (photo) {
    await db.saveWineImage(deps.execute, slug, 'image/jpeg', photo);
    const version = (deps.now || Date.now)();
    image = `/api/stock?resource=image&slug=${encodeURIComponent(slug)}&v=${version}`;
  }

  const data = Object.assign(wine, { image });
  await db.upsertWine(deps.execute, slug, data);
  await refresh(deps);
  if (!editing) await stock.setStockQuantity(deps, slug, quantity);
  return Object.assign({ slug }, data);
}

async function getImage(deps, slug) {
  const row = await dbOf(deps).getWineImage(deps.execute, slug);
  return row ? { mime: row.mime, bytes: Buffer.from(row.data, 'base64') } : null;
}

module.exports = {
  MAX_IMAGE_BYTES, InvalidWineError, DuplicateWineError, WineNotFoundError,
  listOverrides, refresh, saveWine, getImage
};
