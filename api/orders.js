// api/orders.js
const { createOrdersHandler } = require('../lib/handlers/orders.js');
const db = require('../lib/db.js');

module.exports = createOrdersHandler({
  execute: db.getRealExecute(),
  env: {
    MELHOR_ENVIO_CLIENT_ID: process.env.MELHOR_ENVIO_CLIENT_ID,
    MELHOR_ENVIO_CLIENT_SECRET: process.env.MELHOR_ENVIO_CLIENT_SECRET,
    MELHOR_ENVIO_CEP_ORIGEM: process.env.MELHOR_ENVIO_CEP_ORIGEM
  },
  fetchImpl: fetch,
  adminPassword: process.env.ADMIN_PASSWORD,
  sessionSecret: process.env.ADMIN_SESSION_SECRET
});
