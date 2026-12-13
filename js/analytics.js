// js/analytics.js — Google Analytics, só depois do "Aceitar" no aviso de cookies.
// Sem o aceite nada é carregado nem enviado. Só mede no domínio da loja (cópias de
// teste no computador não entram nas contas), sem recursos de publicidade e sem
// dado pessoal: os eventos levam vinhos, valores e número do pedido.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const api = factory();
    root.Analytics = api.create(root);
    root.Analytics.itemsOf = api.itemsOf;
    root.Analytics.init();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const ID = 'G-WMMJF4HPWJ';
  const HOSTS = ['www.vinhoeharmonia.com.br', 'vinhoeharmonia.com.br'];
  const KEY = 'vh_consent'; // 'granted' | 'denied'
  const CAMPAIGN = /^(utm_[a-z_]+|gclid)$/;

  // Endereço da página sem número de pedido e afins; as marcas de campanha
  // ficam, para saber de onde o cliente veio.
  function cleanAddress(location) {
    const kept = new URLSearchParams();
    new URLSearchParams(location.search || '').forEach((value, name) => {
      if (CAMPAIGN.test(name)) kept.append(name, value);
    });
    const query = kept.toString();
    return location.origin + location.pathname + (query ? '?' + query : '') + (location.hash || '');
  }

  // Linhas do carrinho no formato de e-commerce do Analytics.
  function itemsOf(lines) {
    return lines.map((l) => ({ item_id: l.slug, item_name: l.name, price: l.price, quantity: l.qty }));
  }

  function create(win) {
    const doc = win.document;
    let loaded = false;
    let banner = null;

    // Navegador sem armazenamento (aba anônima restrita): pergunta a cada visita.
    function choice() {
      try { return win.localStorage.getItem(KEY); } catch (e) { return null; }
    }

    function remember(value) {
      try { win.localStorage.setItem(KEY, value); } catch (e) { /* vale só nesta página */ }
    }

    function load() {
      if (HOSTS.indexOf(win.location.hostname) === -1) return;
      win['ga-disable-' + ID] = false;
      if (loaded) return;
      loaded = true;
      win.dataLayer = win.dataLayer || [];
      win.gtag = function () { win.dataLayer.push(arguments); };
      win.gtag('consent', 'default', {
        analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
      });
      win.gtag('js', new Date());
      win.gtag('config', ID, {
        page_location: cleanAddress(win.location),
        allow_google_signals: false,
        allow_ad_personalization_signals: false
      });
      const script = doc.createElement('script');
      script.async = true;
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
      doc.head.appendChild(script);
    }

    // Recusou depois de ter aceitado: para de medir e apaga os cookies do Analytics.
    function stop() {
      win['ga-disable-' + ID] = true;
      const domain = win.location.hostname.replace(/^www\./, '');
      String(doc.cookie || '').split(';').map((c) => c.split('=')[0].trim()).filter((n) => n.indexOf('_ga') === 0)
        .forEach((name) => {
          doc.cookie = name + '=; Max-Age=0; path=/';
          doc.cookie = name + '=; Max-Age=0; path=/; domain=.' + domain;
        });
    }

    function node(tag, className, text) {
      const el = doc.createElement(tag);
      if (className) el.className = className;
      if (text) el.textContent = text;
      return el;
    }

    function choose(value) {
      remember(value);
      if (banner) { banner.remove(); banner = null; }
      if (value === 'granted') load(); else stop();
    }

    // Aceitar e Recusar com o mesmo destaque: a escolha é do cliente.
    function ask() {
      if (banner) return;
      banner = node('div', 'cookie-banner');
      banner.setAttribute('role', 'dialog');
      banner.setAttribute('aria-label', 'Aviso de cookies');
      const text = node('p', '', 'Usamos cookies do Google Analytics para entender como a loja é usada e melhorá-la. Eles só são ativados se você aceitar. ');
      const link = node('a', '', 'Política de Privacidade');
      link.href = 'privacidade.html#cookies';
      text.appendChild(link);
      const actions = node('div', 'cookie-actions');
      const refuse = node('button', 'btn btn-ghost', 'Recusar');
      const accept = node('button', 'btn btn-gold', 'Aceitar');
      refuse.type = 'button';
      accept.type = 'button';
      refuse.addEventListener('click', () => choose('denied'));
      accept.addEventListener('click', () => choose('granted'));
      actions.appendChild(refuse);
      actions.appendChild(accept);
      banner.appendChild(text);
      banner.appendChild(actions);
      doc.body.appendChild(banner);
    }

    function init() {
      const footer = doc.querySelector('.site-footer');
      if (footer) {
        const prefs = node('button', 'btn-link cookie-prefs', 'Preferências de cookies');
        prefs.type = 'button';
        prefs.addEventListener('click', ask);
        footer.appendChild(prefs);
      }
      const current = choice();
      if (current === 'granted') load();
      else if (current !== 'denied') ask();
    }

    // Sem aceite (ou fora do domínio da loja) não faz nada.
    function track(name, params) {
      if (loaded && choice() === 'granted') win.gtag('event', name, params || {});
    }

    return { init, track };
  }

  return { create, itemsOf, cleanAddress };
});
