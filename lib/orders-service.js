// lib/orders-service.js
const Pricing = require('../js/pricing.js');
const Catalog = require('../js/catalog.js');
const db = require('./db.js');
const stock = require('./stock-service.js');
const promoService = require('./promo-service.js');
const freightService = require('./freight.js');
const catalogService = require('./catalog-service.js');

class ValidationError extends Error {
  constructor(errors) {
    super(`Invalid order payload: ${errors.join(', ')}`);
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

// O frete calculado aqui é maior do que o que o cliente viu na tela: ele precisa
// ver o valor novo e confirmar antes de o pedido existir.
class FreightChangedError extends Error {
  constructor(freight) {
    super('freight changed');
    this.name = 'FreightChangedError';
    this.freight = freight;
  }
}

// O preço no painel subiu depois que o cliente abriu a loja: ele confere o valor
// novo antes de o pedido existir (a mesma regra do frete).
class PriceChangedError extends Error {
  constructor(items) {
    super('price changed');
    this.name = 'PriceChangedError';
    this.items = items;
  }
}

const CPF_RE = /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/;
const CEP_RE = /^\d{5}-?\d{3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\d{10,11}$/;

// Mesmo limite que o carrinho do navegador aplica (js/store.js clampa 1..99).
// A regra só vale de verdade aqui: o cliente pode postar direto na API.
const MAX_QTY_PER_ITEM = 99;

function isOnSale(slug) {
  const wine = Catalog.findBySlug(slug);
  return !!wine && !wine.hidden;
}

function isValidQty(qty) {
  return Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY_PER_ITEM;
}

function isAdult(birthDateStr, today = new Date()) {
  const birth = new Date(birthDateStr);
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = today.getUTCMonth() - birth.getUTCMonth();
  const dayDiff = today.getUTCDate() - birth.getUTCDate();
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) age -= 1;
  return age >= 18;
}

// `checkCatalog: false` confere só o formato, sem consultar o catálogo: pedido
// malformado é recusado antes de qualquer ida ao banco.
function validateOrderPayload(payload, { checkCatalog = true } = {}) {
  const errors = [];
  const c = payload.customer || {};
  if (!c.fullName || !c.fullName.trim()) errors.push('fullName');
  if (!c.birthDate || !isAdult(c.birthDate)) errors.push('birthDate');
  if (!c.cpf || !CPF_RE.test(c.cpf)) errors.push('cpf');
  if (!c.phone || !PHONE_RE.test(c.phone.replace(/\D/g, ''))) errors.push('phone');
  if (!c.email || !EMAIL_RE.test(c.email)) errors.push('email');

  // A loja só faz envios — não há mais opção de retirada no balcão.
  const d = payload.delivery || {};
  if (d.type === 'delivery') {
    const a = d.address || {};
    for (const field of ['street', 'number', 'cep', 'neighborhood', 'city', 'state']) {
      if (!a[field] || !String(a[field]).trim()) errors.push(field);
    }
    if (a.cep && !CEP_RE.test(a.cep)) errors.push('cep');
  } else {
    errors.push('deliveryType');
  }

  // O navegador manda o frete que mostrou ao cliente; quem decide o valor cobrado
  // é o servidor (freightFor). Aqui só a sanidade: nada de negativo, NaN ou string.
  const freight = d.freightCost;
  if (!(typeof freight === 'number' && Number.isFinite(freight) && freight >= 0)) {
    errors.push('freightCost');
  }

  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    errors.push('items');
  } else if (payload.items.some((item) => !item || (checkCatalog && !isOnSale(item.slug)) || !isValidQty(item.qty))) {
    // Um slug fora do catálogo não tem preço confiável para ser cobrado, e uma
    // qty fracionária/ausente/negativa distorce o total (0.5 vira 50% de
    // desconto; ausente vira NaN, que o Math.max de computeTotals não corrige).
    errors.push('items');
  }
  if (!['pix', 'card'].includes(payload.paymentMethod)) errors.push('paymentMethod');

  return { valid: errors.length === 0, errors };
}

// Frete cobrado: sempre o que o servidor calcula a partir do CEP e das garrafas.
// `shown` (o que o navegador mostrou) só serve para nunca cobrar do cliente mais
// do que ele viu sem ele confirmar.
async function freightFor(deps, { cep, items, promo, shown }) {
  const paid = Pricing.payableSubtotal(items, promo);
  if (paid >= Pricing.FREE_SHIPPING_THRESHOLD) return 0;
  const bottles = items.reduce((sum, item) => sum + item.qty, 0);
  let quote;
  try {
    const quoteFreight = deps.quoteFreight || freightService.quoteFreight;
    quote = await quoteFreight({ ...deps, env: deps.env || {} }, { cep, subtotal: paid, bottles });
  } catch (err) {
    console.error('failed to quote freight for an order', err);
    quote = { ...Pricing.fallbackFreight(paid), source: 'fallback' };
  }
  // Melhor Envio fora do ar bem na hora do pedido: vale a cotação maior que o
  // cliente já tinha visto, em vez do valor fixo.
  if (quote.source === 'fallback' && shown > quote.cost) return shown;
  if (quote.cost > shown + 0.005) throw new FreightChangedError(quote.cost);
  return quote.cost;
}

async function createOrder(deps, payload) {
  const shape = validateOrderPayload(payload, { checkCatalog: false });
  if (!shape.valid) throw new ValidationError(shape.errors);

  // Preços, nomes e vinhos novos ou ocultos: o que vale é o que está no painel.
  await catalogService.refresh(deps);
  const { valid, errors } = validateOrderPayload(payload);
  if (!valid) throw new ValidationError(errors);

  const raised = payload.items
    .map((item) => ({ item, wine: Catalog.findBySlug(item.slug) }))
    .filter(({ item, wine }) => typeof item.shownPrice === 'number' && wine.price > item.shownPrice + 0.005)
    .map(({ wine }) => ({ slug: wine.slug, name: wine.name, price: wine.price }));
  if (raised.length) throw new PriceChangedError(raised);

  // Nunca confie no preço vindo do navegador: reconstrói cada item a partir do
  // catálogo, aproveitando do cliente só slug, qty e note.
  const items = payload.items.map((item) => {
    const wine = Catalog.findBySlug(item.slug);
    return { slug: wine.slug, name: wine.name, price: wine.price, qty: item.qty, note: item.note };
  });

  // CREATE TABLE IF NOT EXISTS é idempotente e barato: garante que a tabela
  // exista em um banco recém-criado, sem precisar de um passo de migração.
  await db.ensureSchema(deps.execute);

  // A promoção só vale com o interruptor ligado, e o desconto depende da forma de
  // pagamento: quem decide é sempre o servidor, nunca o que o navegador mandou.
  const promo = { active: await promoService.isBlackFridayActive(deps), method: payload.paymentMethod };
  // Calculado ANTES de baixar o estoque: pedido recusado não segura garrafa.
  const freight = await freightFor(deps, {
    cep: payload.delivery.address.cep, items, promo, shown: payload.delivery.freightCost
  });
  const totals = Pricing.computeTotals(items, payload.couponCode, freight, promo);

  const row = {
    fullName: payload.customer.fullName.trim(),
    birthDate: payload.customer.birthDate,
    cpf: payload.customer.cpf,
    phone: payload.customer.phone,
    email: payload.customer.email,
    deliveryType: payload.delivery.type,
    address: payload.delivery.address,
    items,
    couponCode: totals.couponCode,
    subtotal: totals.subtotal,
    discount: totals.discount,
    promoDiscount: totals.promoDiscount,
    freight: totals.freight,
    total: totals.total,
    paymentMethod: payload.paymentMethod
  };

  // Baixa o estoque ANTES de gravar o pedido, e de forma atômica: com poucas
  // garrafas por vinho, dois clientes finalizando ao mesmo tempo não podem
  // levar a mesma garrafa. Lança OutOfStockError se faltar saldo.
  const stockDeps = { execute: deps.execute };
  await stock.reserveItems(stockDeps, items);

  let id;
  try {
    ({ id } = await db.insertOrder(deps.execute, row));
  } catch (err) {
    // O pedido não foi gravado: as garrafas voltam para a prateleira.
    await stock.releaseItems(stockDeps, items);
    throw err;
  }
  return { id, ...totals };
}

// ---- venda direta (lançada no painel) ---------------------------------------

const MANUAL_DELIVERY = ['pickup', 'hand', 'delivery'];
const MANUAL_PAYMENT = ['pix', 'card', 'cash'];
const MAX_AMOUNT = 10000;

const isMoney = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAX_AMOUNT;
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

const brazilDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
});

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Pedido que a dona da loja lança à mão. Só o nome e os vinhos são obrigatórios;
// o preço e o frete são os que ela digitou. Baixa o estoque como qualquer pedido.
async function createManualOrder(deps, payload) {
  await catalogService.refresh(deps);
  const data = payload && typeof payload === 'object' ? payload : {};
  const customer = data.customer || {};
  const today = brazilDate.format(new Date((deps.now || Date.now)()));
  const errors = [];

  const fullName = text(customer.fullName, 120);
  if (!fullName) errors.push('fullName');
  const lines = Array.isArray(data.items) ? data.items : [];
  if (!lines.length || lines.some((i) => !i || !Catalog.findBySlug(i.slug) || !isValidQty(i.qty) || !isMoney(i.price))) errors.push('items');
  if (!MANUAL_DELIVERY.includes(data.deliveryType)) errors.push('deliveryType');
  if (!isMoney(data.freight)) errors.push('freight');
  if (!MANUAL_PAYMENT.includes(data.paymentMethod)) errors.push('paymentMethod');
  const saleDate = data.saleDate || today;
  if (!isRealDate(saleDate) || saleDate > today) errors.push('saleDate');
  if (errors.length) throw new ValidationError(errors);

  const items = lines.map((i) => ({ slug: i.slug, name: Catalog.findBySlug(i.slug).name, price: round2(i.price), qty: i.qty }));
  const subtotal = round2(items.reduce((sum, i) => sum + i.price * i.qty, 0));
  const freight = round2(data.freight);
  const total = round2(subtotal + freight);

  await db.ensureSchema(deps.execute);
  const row = {
    fullName,
    birthDate: null,
    cpf: '',
    phone: text(customer.phone, 30),
    email: '',
    deliveryType: data.deliveryType,
    address: { street: data.deliveryType === 'pickup' ? '' : text(data.address, 240) },
    items,
    couponCode: null,
    subtotal,
    discount: 0,
    promoDiscount: 0,
    freight,
    total,
    paymentMethod: data.paymentMethod,
    source: 'manual',
    // Venda de hoje fica com a hora de agora; de um dia anterior, ao meio-dia.
    createdAt: saleDate === today ? null : `${saleDate}T12:00:00-03:00`
  };

  const stockDeps = { execute: deps.execute };
  await stock.reserveItems(stockDeps, items);
  try {
    const { id } = await db.insertOrder(deps.execute, row);
    return { id, subtotal, freight, total };
  } catch (err) {
    await stock.releaseItems(stockDeps, items);
    throw err;
  }
}

async function listOrdersForAdmin(deps) {
  // Cobre o caso de abrir /admin antes do primeiro pedido (tabela ainda não existe).
  await db.ensureSchema(deps.execute);
  return db.listOrders(deps.execute);
}

async function setOrderStatus(deps, id, status) {
  return db.updateOrderStatus(deps.execute, id, status);
}

// Fonte de verdade para o que será cobrado: o pedido já gravado, com os preços
// reconstruídos do catálogo por createOrder — nunca o total/itens que o
// navegador manda em /api/create-payment.
async function getOrderForPayment(deps, id) {
  return db.getOrderById(deps.execute, id);
}

module.exports = { ValidationError, FreightChangedError, PriceChangedError, MAX_QTY_PER_ITEM, isAdult, validateOrderPayload, createOrder, createManualOrder, listOrdersForAdmin, setOrderStatus, getOrderForPayment };
