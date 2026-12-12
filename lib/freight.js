// lib/freight.js
const Pricing = require('../js/pricing.js');
const meService = require('./melhor-envio-service.js');

const APP_USER_AGENT = 'Vinho & Harmonia (contato@vinhoeharmonia.com.br)';

// Regra do dono: cada garrafa pesa 1 kg e vai sempre na caixa padrão de 6, mesmo
// que seja uma só. Medidas em cm PROVISÓRIAS (caixa de papelão comum para 6
// garrafas): trocar aqui quando ele informar as da caixa que usa.
const BOX = { width: 27, height: 33, length: 18 };
const BOTTLES_PER_BOX = 6;
const KG_PER_BOTTLE = 1;
const MAX_BOTTLES = 600;

// Pedido em caixas: as cheias (todas iguais, cota uma e multiplica) e a que sobra.
function planBoxes(bottles) {
  const full = Math.floor(bottles / BOTTLES_PER_BOX);
  const rest = bottles % BOTTLES_PER_BOX;
  return [{ bottles: BOTTLES_PER_BOX, count: full }, { bottles: rest, count: rest ? 1 : 0 }]
    .filter((box) => box.count > 0);
}

// Preço de cada serviço (transportadora) para uma caixa.
async function quoteBox({ env, fetchImpl }, accessToken, cep, box, insurance) {
  const response = await fetchImpl('https://melhorenvio.com.br/api/v2/me/shipment/calculate', {
    method: 'POST',
    // Sem resposta em 8 segundos, vale o frete fixo: o pedido não pode travar.
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': APP_USER_AGENT
    },
    body: JSON.stringify({
      from: { postal_code: env.MELHOR_ENVIO_CEP_ORIGEM },
      to: { postal_code: cep },
      products: [{ id: 'caixa', ...BOX, weight: box.bottles * KG_PER_BOTTLE, insurance_value: insurance, quantity: 1 }]
    })
  });
  if (!response.ok) throw new Error(`melhor envio http ${response.status}`);
  const prices = new Map();
  for (const q of await response.json()) {
    if (q.error || !(q.custom_price || q.price)) continue;
    const service = q.id !== undefined ? q.id : q.name;
    const price = Number(q.custom_price || q.price);
    if (!prices.has(service) || price < prices.get(service)) prices.set(service, price);
  }
  return prices;
}

// Menor total levando todas as caixas pela mesma transportadora; quem não aceita
// alguma das caixas fica de fora.
async function cheapestTotal(deps, accessToken, cep, subtotal, bottles) {
  let totals = null;
  for (const box of planBoxes(bottles)) {
    const insurance = Math.round((subtotal * box.bottles * 100) / bottles) / 100;
    const prices = await quoteBox(deps, accessToken, cep, box, insurance);
    const next = new Map();
    for (const [service, price] of prices) {
      if (totals === null) next.set(service, price * box.count);
      else if (totals.has(service)) next.set(service, totals.get(service) + price * box.count);
    }
    totals = next;
  }
  if (!totals.size) throw new Error('no valid melhor envio quotes');
  return Math.min(...totals.values());
}

async function quoteFreight(deps, { cep, subtotal, bottles }) {
  const { env } = deps;
  // O frete fixo não pode falhar o pedido, mas o motivo precisa aparecer nos
  // registros da Vercel (procure por "[frete]"). Só a mensagem, nunca o token.
  const log = deps.log || console.warn;
  const explain = (reason) => log('[frete] usando o valor fixo: ' + reason);

  if (!env.MELHOR_ENVIO_CEP_ORIGEM) {
    explain('variável MELHOR_ENVIO_CEP_ORIGEM não configurada');
  } else {
    try {
      const accessToken = await meService.getValidAccessToken(deps);
      if (accessToken) {
        const count = Number.isInteger(bottles) && bottles > 0 ? Math.min(bottles, MAX_BOTTLES) : 1;
        const cheapest = await cheapestTotal(deps, accessToken, cep, subtotal, count);
        if (subtotal >= Pricing.FREE_SHIPPING_THRESHOLD) {
          return { cost: 0, free: true, source: 'melhor-envio' };
        }
        return { cost: Math.round(cheapest * 100) / 100, free: false, source: 'melhor-envio' };
      }
      explain('Melhor Envio not connected or no valid token (conecte em /admin.html)');
    } catch (err) {
      explain(err.message);
    }
  }

  const fallback = Pricing.fallbackFreight(subtotal);
  return { ...fallback, source: 'fallback' };
}

module.exports = { quoteFreight };
