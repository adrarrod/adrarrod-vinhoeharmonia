// lib/handlers/orders.js
const svc = require('../orders-service.js');
const auth = require('../auth.js');
const stock = require('../stock-service.js');

function createOrdersHandler(deps) {
  // env e fetchImpl: o servidor cota o frete no Melhor Envio ao gravar o pedido.
  const serviceDeps = {
    execute: deps.execute, env: deps.env, fetchImpl: deps.fetchImpl, db: deps.db, quoteFreight: deps.quoteFreight, now: deps.now
  };

  function isAdmin(req) {
    const cookies = auth.parseCookies(req.headers.cookie);
    return auth.verifySession(cookies[auth.SESSION_COOKIE_NAME], deps.adminPassword, deps.sessionSecret);
  }

  // Venda direta lançada no painel (só o admin).
  async function createManual(req, res) {
    if (!isAdmin(req)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    try {
      res.status(201).json(await svc.createManualOrder(serviceDeps, req.body));
    } catch (err) {
      if (err instanceof svc.ValidationError) {
        res.status(400).json({ errors: err.errors });
      } else if (err instanceof stock.OutOfStockError) {
        res.status(409).json({ error: 'out_of_stock', items: err.items });
      } else {
        console.error('failed to record a manual order', err);
        res.status(500).json({ error: 'internal_error' });
      }
    }
  }

  return async function handler(req, res) {
    if (req.method === 'POST') {
      if (req.query && req.query.action === 'manual') return createManual(req, res);
      try {
        const result = await svc.createOrder(serviceDeps, req.body);
        res.status(201).json(result);
      } catch (err) {
        if (err instanceof svc.ValidationError) {
          res.status(400).json({ errors: err.errors });
        } else if (err instanceof svc.PriceChangedError) {
          // 409: o preço subiu no painel; o navegador mostra o novo.
          res.status(409).json({ error: 'price_changed', items: err.items });
        } else if (err instanceof svc.FreightChangedError) {
          // 409: o navegador mostra o frete novo e o cliente envia de novo.
          res.status(409).json({ error: 'freight_changed', freight: err.freight });
        } else if (err instanceof stock.OutOfStockError) {
          // 409: o pedido era válido, mas o estoque mudou (alguém levou antes,
          // ou o carrinho estava desatualizado). O navegador ajusta o carrinho.
          res.status(409).json({ error: 'out_of_stock', items: err.items });
        } else {
          res.status(500).json({ error: 'internal_error' });
        }
      }
      return;
    }

    if (req.method === 'GET') {
      if (!isAdmin(req)) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      try {
        const orders = await svc.listOrdersForAdmin(serviceDeps);
        res.status(200).json(orders);
      } catch (err) {
        console.error('failed to list orders', err);
        res.status(500).json({ error: 'internal_error' });
      }
      return;
    }

    res.status(405).json({ error: 'method_not_allowed' });
  };
}

module.exports = { createOrdersHandler };
