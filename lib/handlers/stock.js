// lib/handlers/stock.js
const auth = require('../auth.js');
const stock = require('../stock-service.js');
const promo = require('../promo-service.js');
const catalog = require('../catalog-service.js');

function createStockHandler(deps) {
  function isAdmin(req) {
    const cookies = auth.parseCookies(req.headers.cookie);
    return auth.verifySession(cookies[auth.SESSION_COOKIE_NAME], deps.adminPassword, deps.sessionSecret);
  }

  // Vinho cadastrado no painel precisa existir aqui também. Se o banco dos vinhos
  // falhar, o estoque do catálogo do site continua respondendo.
  async function refreshCatalog() {
    try {
      await catalog.refresh(deps);
    } catch (err) {
      console.error('failed to read wines', err);
    }
  }

  async function sendWines(res) {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ wines: await catalog.listOverrides(deps) });
    } catch (err) {
      console.error('failed to list wines', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }

  // A URL da foto muda a cada troca (&v=), então pode ficar guardada para sempre.
  async function sendImage(slug, res) {
    try {
      const image = await catalog.getImage(deps, String(slug || ''));
      if (!image) {
        res.status(404).json({ error: 'not_found' });
        return;
      }
      res.setHeader('Content-Type', image.mime);
      res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).end(image.bytes);
    } catch (err) {
      console.error('failed to read wine image', err);
      res.status(500).json({ error: 'internal_error' });
    }
  }

  async function saveWine(req, res) {
    try {
      res.status(200).json({ wine: await catalog.saveWine(deps, req.body) });
    } catch (err) {
      if (err instanceof catalog.InvalidWineError) {
        res.status(400).json({ error: 'invalid_wine', errors: err.errors });
      } else if (err instanceof catalog.DuplicateWineError) {
        res.status(409).json({ error: 'duplicate_wine' });
      } else if (err instanceof catalog.WineNotFoundError) {
        res.status(404).json({ error: 'not_found' });
      } else {
        console.error('failed to save wine', err);
        res.status(500).json({ error: 'internal_error' });
      }
    }
  }

  return async function handler(req, res) {
    if (req.method === 'GET' && req.query && req.query.resource === 'wines') return sendWines(res);
    if (req.method === 'GET' && req.query && req.query.resource === 'image') return sendImage(req.query.slug, res);

    // Público: a loja precisa saber o que ainda está disponível. Nunca em cache,
    // senão o cliente veria um estoque que já acabou.
    // Público: a vitrine pergunta se a Black Friday está ligada. Nunca em cache.
    if (req.method === 'GET' && req.query && req.query.resource === 'promo') {
      try {
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(await promo.state(deps));
      } catch (err) {
        console.error('failed to read promo state', err);
        res.status(500).json({ error: 'internal_error' });
      }
      return;
    }

    if (req.method === 'GET') {
      try {
        await refreshCatalog();
        const map = await stock.getStockMap(deps);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(map);
      } catch (err) {
        console.error('failed to read stock', err);
        res.status(500).json({ error: 'internal_error' });
      }
      return;
    }

    // Só o admin ajusta o estoque (reposição, garrafa quebrada, contagem).
    if (req.method === 'POST') {
      if (!isAdmin(req)) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      // Liga/desliga a Black Friday (só o admin).
      if (req.query && req.query.action === 'promo') {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        try {
          await promo.setBlackFridayActive(deps, body.blackFriday);
          res.status(200).json({ blackFriday: body.blackFriday });
        } catch (err) {
          if (err instanceof promo.InvalidPromoError) {
            res.status(400).json({ error: 'invalid_promo' });
          } else {
            console.error('failed to set promo state', err);
            res.status(500).json({ error: 'internal_error' });
          }
        }
        return;
      }

      if (req.query && req.query.action === 'wine') return saveWine(req, res);

      const { slug, quantity } = req.body || {};
      try {
        await refreshCatalog();
        await stock.setStockQuantity(deps, slug, quantity);
        res.status(200).json({ ok: true });
      } catch (err) {
        if (err instanceof stock.InvalidStockError) {
          res.status(400).json({ error: err.message });
        } else {
          console.error('failed to set stock', err);
          res.status(500).json({ error: 'internal_error' });
        }
      }
      return;
    }

    res.status(405).json({ error: 'method_not_allowed' });
  };
}

module.exports = { createStockHandler };
