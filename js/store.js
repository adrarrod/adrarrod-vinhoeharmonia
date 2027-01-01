// js/store.js — toda a interação da loja Vinho & Harmonia.
// Depende de window.Catalog (js/catalog.js) e window.Pricing (js/pricing.js),
// carregados antes deste arquivo.
(function () {
  'use strict';

  var Catalog = window.Catalog;
  var Pricing = window.Pricing;

  // ---------------------------------------------------------------- consts --
  // Chave PIX da loja. O frontend é 100% estático (sem templating no servidor),
  // então a chave fica hardcoded aqui. Ver comentário em .env.example.
  var PIX_KEY = 'contato@vinhoeharmonia.com.br';

  var AGE_KEY = 'idade_confirmada';
  var CART_KEY = 'vh_cart';
  var LAST_ORDER_KEY = 'vh_last_order';
  // Guarda o pedido enquanto o cliente está no checkout do Mercado Pago: o
  // redirect é uma navegação completa, então o estado em memória se perde.
  var PENDING_MP_KEY = 'vh_pending_mp';

  var BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  function money(value) { return BRL.format(Number(value) || 0); }

  function formatAbv(abv) {
    var str = Number.isInteger(abv) ? String(abv) : abv.toFixed(1).replace('.', ',');
    return str + '% vol.';
  }

  var FIELD_LABELS = {
    fullName: 'Nome completo',
    birthDate: 'Data de nascimento (é preciso ter 18 anos ou mais)',
    cpf: 'CPF',
    phone: 'Celular',
    email: 'E-mail',
    street: 'Rua',
    number: 'Número',
    cep: 'CEP',
    neighborhood: 'Bairro',
    city: 'Cidade',
    state: 'Estado',
    items: 'Carrinho vazio',
    paymentMethod: 'Forma de pagamento',
    deliveryType: 'Tipo de entrega'
  };

  // ----------------------------------------------------------------- utils --
  function $(sel, scope) { return (scope || document).querySelector(sel); }
  function $$(sel, scope) { return Array.prototype.slice.call((scope || document).querySelectorAll(sel)); }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* modo privado */ }
  }

  var toastTimer = null;
  function toast(message) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2000);
  }

  function lockScroll() {
    var anyOpen = $$('.overlay').some(function (o) { return !o.hidden; }) || !$('#confirmation').hidden;
    document.body.classList.toggle('no-scroll', anyOpen);
  }

  function openOverlay(el) { el.hidden = false; lockScroll(); }
  function closeOverlay(el) { el.hidden = true; lockScroll(); }

  // ----------------------------------------------------------------- state --
  // Vinhos editados ou cadastrados no painel. A última lista conhecida entra já
  // na abertura (antes de ler o carrinho); loadWines() busca a atual em seguida.
  var WINES_KEY = 'vh_wines';
  var savedWines = readJSON(WINES_KEY, []);
  var winesSignature = JSON.stringify(savedWines);
  Catalog.applyOverrides(savedWines);

  var state = {
    cart: sanitizeCart(readJSON(CART_KEY, [])),
    deliveryType: 'delivery',
    freight: { cost: null, free: false, quoted: false },
    coupon: { code: null, valid: false },
    paymentMethod: 'pix',
    modalSlug: null,
    pendingDeepLink: null,
    soldOutSignature: '',
    deferredInstallPrompt: null,
    pwaDismissed: false,
    stock: null,
    promo: false // Black Friday ligada? (interruptor do painel; /api/stock?resource=promo)
  };

  function sanitizeCart(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    raw.forEach(function (item) {
      if (!item || typeof item.slug !== 'string') return;
      var wine = Catalog.findBySlug(item.slug);
      if (!wine) return; // item saiu do catálogo
      var qty = Math.max(1, Math.min(99, parseInt(item.qty, 10) || 1));
      out.push({ slug: wine.slug, name: wine.name, price: wine.price, qty: qty, note: typeof item.note === 'string' ? item.note : '' });
    });
    return out;
  }

  function persistCart() { writeJSON(CART_KEY, state.cart); }

  function subtotal() { return Pricing.calcSubtotal(state.cart); }

  // ------------------------------------------------------ promoção (preços) --
  // Com a Black Friday ligada, o desconto depende da forma de pagamento (PIX ou
  // cartão) e só vale para os vinhos da promoção. O servidor refaz esta conta no
  // pedido; aqui ela só mostra ao cliente o que ele vai pagar.
  function promoOption() { return { active: state.promo, method: state.paymentMethod }; }

  function payableSubtotal() { return Pricing.payableSubtotal(state.cart, promoOption()); }

  function promoPct(method) { return Math.round(Promocao.BLACK_FRIDAY.rates[method] * 100); }

  function promoMethodLabel(method) { return method === 'pix' ? 'PIX' : 'cartão'; }

  function isOnPromo(wine) { return state.promo && Promocao.isPromoWine(wine.slug); }

  // Preço no cartão do vinho: normal, ou "De R$ X / R$ Y no PIX / R$ Z no cartão".
  function priceHtml(wine) {
    if (!isOnPromo(wine)) return '<p class="card-price">' + money(wine.price) + '</p>';
    return '' +
      '<div class="card-promo">' +
        '<span class="promo-badge">Black Friday</span>' +
        '<p class="price-old">De ' + money(wine.price) + '</p>' +
        '<p class="price-pix"><strong>' + money(Promocao.priceFor(wine.price, 'pix')) + '</strong> no PIX <em>−' + promoPct('pix') + '%</em></p>' +
        '<p class="price-card">' + money(Promocao.priceFor(wine.price, 'card')) + ' no cartão <em>−' + promoPct('card') + '%</em></p>' +
      '</div>';
  }

  function modalPriceHtml(wine) {
    if (!isOnPromo(wine)) return esc(money(wine.price));
    return '' +
      '<span class="price-old">De ' + money(wine.price) + '</span> ' +
      '<strong>' + money(Promocao.priceFor(wine.price, 'pix')) + '</strong> no PIX <em>−' + promoPct('pix') + '%</em><br>' +
      '<span class="price-card">ou ' + money(Promocao.priceFor(wine.price, 'card')) + ' no cartão <em>−' + promoPct('card') + '%</em></span>';
  }

  function cartCount() {
    return state.cart.reduce(function (sum, item) { return sum + item.qty; }, 0);
  }

  function findCartItem(slug) {
    return state.cart.filter(function (i) { return i.slug === slug; })[0];
  }

  // ---------------------------------------------------------------- estoque --
  // state.stock é o estoque ao vivo de /api/stock (slug -> quantidade). null =
  // ainda não carregou (ou a chamada falhou): sem limite local, mas o servidor
  // continua barrando o que não existe — quem decide é sempre ele.
  function stockOf(slug) {
    return state.stock && typeof state.stock[slug] === 'number' ? state.stock[slug] : null;
  }

  function maxQty(slug) {
    var wine = Catalog.findBySlug(slug);
    if (wine && wine.hidden) return 0; // tirado da loja no painel
    var s = stockOf(slug);
    return s === null ? 99 : Math.min(99, s);
  }

  function stockMessage(name, available) {
    if (available <= 0) return name + ' está esgotado';
    return 'Só temos ' + available + (available === 1 ? ' unidade' : ' unidades') + ' de ' + name;
  }

  // Etapas da compra no Google Analytics (só mede quem aceitou; ver analytics.js).
  function track(name, params) {
    if (window.Analytics) window.Analytics.track(name, params);
  }

  function trackItems(lines) {
    return window.Analytics ? window.Analytics.itemsOf(lines) : [];
  }

  function addToCart(slug, qty, note) {
    var wine = Catalog.findBySlug(slug);
    if (!wine) return;
    var requested = Math.max(1, parseInt(qty, 10) || 1);
    var existing = findCartItem(slug);
    var room = maxQty(slug) - (existing ? existing.qty : 0);
    if (room <= 0) { toast(stockMessage(wine.name, maxQty(slug))); return; }
    var amount = Math.min(requested, room);
    if (existing) {
      existing.qty = Math.min(99, existing.qty + amount);
      if (note) existing.note = note;
    } else {
      state.cart.push({ slug: wine.slug, name: wine.name, price: wine.price, qty: amount, note: note || '' });
    }
    track('add_to_cart', { currency: 'BRL', value: wine.price * amount, items: trackItems([{ slug: wine.slug, name: wine.name, price: wine.price, qty: amount }]) });
    afterCartChange();
    toast(amount < requested ? stockMessage(wine.name, maxQty(slug)) : wine.name + ' adicionado');
  }

  function setCartQty(slug, qty) {
    var item = findCartItem(slug);
    if (!item) return;
    var next = parseInt(qty, 10) || 0;
    var limit = maxQty(slug);
    if (next > limit) { toast(stockMessage(item.name, limit)); next = limit; }
    if (next <= 0) {
      state.cart = state.cart.filter(function (i) { return i.slug !== slug; });
    } else {
      item.qty = next;
    }
    afterCartChange();
  }

  function afterCartChange() {
    persistCart();
    // Uma cotação de frete antiga não vale para outro subtotal: zera o estado
    // e também a dica ao lado do CEP, que senão continuaria mostrando o valor
    // antigo enquanto o resumo já exibe o novo.
    state.freight = { cost: null, free: false, quoted: false };
    var freightHint = $('#freight-hint');
    if (freightHint) {
      freightHint.className = 'field-hint';
      freightHint.textContent = '';
    }
    renderFab();
    renderCart();
    renderCheckoutSummary();
    // O frete depende da quantidade de garrafas: com a finalização aberta, cota
    // de novo na hora.
    var sheet = $('#checkout-sheet');
    if (sheet && !sheet.hidden && state.cart.length) quoteFreight();
  }

  // -------------------------------------------------------------- age gate --
  var ageConfirmed = false;

  function initAgeGate() {
    var gate = $('#age-gate');
    var confirmed = false;
    try { confirmed = localStorage.getItem(AGE_KEY) === '1'; } catch (e) { confirmed = false; }

    if (confirmed) {
      ageConfirmed = true;
      gate.hidden = true;
      lockScroll();
      flushDeepLink();
      return;
    }

    openOverlay(gate);

    $('#age-yes').addEventListener('click', function () {
      try { localStorage.setItem(AGE_KEY, '1'); } catch (e) { /* ignore */ }
      ageConfirmed = true;
      closeOverlay(gate);
      flushDeepLink();
    });

    $('#age-no').addEventListener('click', function () {
      window.location.href = 'https://www.google.com';
    });
  }

  // ------------------------------------------------------------- catálogo ---
  function cardTemplate(wine) {
    return '' +
      '<article class="card" data-slug="' + esc(wine.slug) + '">' +
        '<div class="card-photo">' +
          '<img src="' + esc(wine.image) + '" alt="Garrafa de ' + esc(wine.name) + '" loading="lazy" width="400" height="400">' +
          '<button class="card-view" type="button" data-open="' + esc(wine.slug) + '" aria-label="Ver detalhes de ' + esc(wine.name) + '">👁</button>' +
        '</div>' +
        '<div class="card-body">' +
          '<button class="card-name" type="button" data-open="' + esc(wine.slug) + '">' + esc(wine.name) + '</button>' +
          '<p class="card-meta">' + esc(wine.country) + ' &middot; ' + esc(wine.grape) + '</p>' +
          priceHtml(wine) +
          '<p class="soldout-label">Esgotado</p>' +
          '<div class="card-actions">' +
            '<div class="stepper" data-card-qty>' +
              '<button type="button" data-step="-1" aria-label="Diminuir quantidade">&minus;</button>' +
              '<span class="qty" data-qty>1</span>' +
              '<button type="button" data-step="1" aria-label="Aumentar quantidade">+</button>' +
            '</div>' +
            '<button class="btn btn-gold btn-add" type="button" data-add="' + esc(wine.slug) + '">Adicionar</button>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  // Vitrine por categoria, só com os vinhos que têm estoque. Categoria que ficou
  // sem nenhum vinho some junto com a aba. Pinta de novo toda vez que a lista de
  // esgotados muda (ver refreshWinesOnStockChange).
  function paintCatalog() {
    var tabs = $('#tabs');
    var catalog = $('#catalog');
    var tabsHtml = '';
    var sectionsHtml = '';
    var available = Catalog.inStock(state.stock);

    Catalog.CATEGORIES.forEach(function (category, index) {
      var id = 'cat-' + index;
      var wines = available.filter(function (w) { return w.category === category; });
      if (!wines.length) return;
      tabsHtml += '<button class="tab' + (!tabsHtml ? ' active' : '') + '" type="button" data-target="' + id + '">' + esc(category) + '</button>';
      sectionsHtml += '' +
        '<section class="category" id="' + id + '" data-category="' + esc(category) + '">' +
          '<div class="category-head">' +
            '<h2>' + esc(category) + '</h2>' +
            '<span class="category-count">' + wines.length + ' rótulos</span>' +
          '</div>' +
          '<div class="grid">' + wines.map(cardTemplate).join('') + '</div>' +
        '</section>';
    });

    tabs.innerHTML = tabsHtml;
    catalog.innerHTML = sectionsHtml;
    initScrollSpy();
  }

  function renderCatalog() {
    var tabs = $('#tabs');
    var catalog = $('#catalog');

    paintCatalog();

    tabs.addEventListener('click', function (event) {
      var tab = event.target.closest('.tab');
      if (!tab) return;
      var section = document.getElementById(tab.dataset.target);
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    catalog.addEventListener('click', handleCatalogClick);
  }

  // Compartilhado entre #catalog e #search-results-grid: abrir modal, stepper
  // de quantidade e adicionar ao carrinho funcionam igual nos dois.
  function handleCatalogClick(event) {
    var opener = event.target.closest('[data-open]');
    if (opener) { openProductModal(opener.dataset.open); return; }

    var stepBtn = event.target.closest('[data-step]');
    if (stepBtn) {
      var box = stepBtn.closest('[data-card-qty]');
      var label = $('[data-qty]', box);
      var cardSlug = stepBtn.closest('.card').dataset.slug;
      var limit = Math.max(1, maxQty(cardSlug));
      var wanted = (parseInt(label.textContent, 10) || 1) + parseInt(stepBtn.dataset.step, 10);
      if (wanted > limit) toast(stockMessage(Catalog.findBySlug(cardSlug).name, limit));
      label.textContent = String(Math.max(1, Math.min(limit, wanted)));
      return;
    }

    var addBtn = event.target.closest('[data-add]');
    if (addBtn) {
      var card = addBtn.closest('.card');
      var qtyLabel = $('[data-qty]', card);
      addToCart(addBtn.dataset.add, parseInt(qtyLabel.textContent, 10) || 1, '');
      qtyLabel.textContent = '1';
    }
  }

  // ------------------------------------------------------- harmonizações ---
  // Três cartões de pratos, lado a lado (dados em js/harmonizacao.js). Cada um leva
  // à seção correspondente de harmonizacao.html.
  function initHarmonization() {
    var section = $('#harmonizacoes');
    var track = $('#hz-track');
    var Hz = window.Harmonizacao;
    if (!section || !track || !Hz) { if (section) section.hidden = true; return; }

    track.innerHTML = Hz.HOME_CARDS.map(function (type) {
      return '' +
        '<article class="hz-card">' +
          '<img src="' + esc(type.image) + '" alt="' + esc(type.imageAlt) + '" loading="lazy" width="960" height="600">' +
          '<div class="hz-card-body">' +
            '<h3>' + esc(type.title) + '</h3>' +
            '<p>' + esc(type.cardText) + '</p>' +
            '<a class="btn btn-ghost" href="' + esc(Hz.pageUrl(type)) + '" aria-label="Saiba mais sobre harmonização com ' + esc(type.title) + '">Saiba mais</a>' +
          '</div>' +
        '</article>';
    }).join('');
  }

  // ------------------------------------------------------------- coleções ---
  // Banner na home (js/colecoes.js) -> index.html#slug -> a própria home mostra só
  // os vinhos da coleção, com carrinho, estoque e popup iguais aos da vitrine.
  function currentCollection() {
    var Co = window.Colecoes;
    if (!Co || !window.location.hash) return undefined;
    var slug;
    try { slug = decodeURIComponent(window.location.hash.slice(1)); } catch (e) { return undefined; }
    return Co.findActive(slug, new Date(), undefined, { promo: state.promo });
  }

  // Saiu da coleção (busca, filtro ou "Voltar"): tira o #slug da URL para o
  // endereço não continuar apontando para uma tela que não está mais aberta.
  function leaveCollectionHash() {
    if (currentCollection()) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  function renderBanners() {
    var box = $('#colecao-banners');
    var Co = window.Colecoes;
    var active = Co ? Co.activeCollections(new Date(), undefined, { promo: state.promo }) : [];
    box.innerHTML = active.map(function (c) {
      if (c.teaser) {
        return '' +
          '<section class="banner-teaser" aria-labelledby="teaser-' + esc(c.slug) + '">' +
            '<h2 class="banner-teaser-title" id="teaser-' + esc(c.slug) + '">' + esc(c.title) + '</h2>' +
            '<picture>' +
              '<source media="(max-width: 600px)" srcset="' + esc(c.bannerMobile) + '">' +
              '<img src="' + esc(c.bannerDesktop) + '" alt="' + esc(c.bannerAlt) + '" width="1600" height="640">' +
            '</picture>' +
          '</section>';
      }
      return '' +
        '<a class="banner-link" href="#' + esc(c.slug) + '">' +
          '<picture>' +
            '<source media="(max-width: 600px)" srcset="' + esc(c.bannerMobile) + '">' +
            '<img src="' + esc(c.bannerDesktop) + '" alt="' + esc(c.bannerAlt) + '" width="1600" height="640">' +
          '</picture>' +
          '<span class="banner-cta">' + esc(c.ctaText) + ' &rarr;</span>' +
        '</a>';
    }).join('');
    box.hidden = active.length === 0;
  }

  function showCollection(collection) {
    var wines = collection.wines
      .map(function (slug) { return Catalog.findBySlug(slug); })
      .filter(function (w) { return w && !Catalog.isSoldOut(w.slug, state.stock); });

    $('#tabs').hidden = true;
    $('#catalog').hidden = true;
    $('#harmonizacoes').hidden = true;
    $('#colecao-banners').hidden = true;
    $('#search-results').hidden = true;
    $('#colecao-view').hidden = false;

    $('#colecao-title').textContent = collection.title;
    $('#colecao-intro').textContent = collection.intro;
    $('#colecao-count').textContent = wines.length + ' rótulos';
    var grid = $('#colecao-grid');
    grid.className = collection.dishes ? 'pratos' : 'grid';
    grid.innerHTML = collection.dishes ? dishesHtml(collection) : wines.map(cardTemplate).join('');
    applyStockToCards();
    initDishVideos();
  }

  // ---------------------------------------------- curadoria por pratos ----
  // Cada prato: a animação e os vinhos que o acompanham. Na tela larga o CSS põe
  // a animação à esquerda e os vinhos à direita; no celular ela vem em cima.
  function dishesHtml(collection) {
    var dishes = window.Colecoes.availableDishes(collection, function (slug) { return Catalog.isSoldOut(slug, state.stock); });
    if (!dishes.length) return '<p class="search-empty">Os vinhos desta curadoria estão esgotados no momento.</p>';
    return dishes.map(function (dish) {
      var wines = dish.wines.map(function (slug) { return Catalog.findBySlug(slug); }).filter(Boolean);
      return '' +
        '<section class="prato" aria-labelledby="prato-' + esc(dish.id) + '">' +
          '<h3 class="prato-titulo" id="prato-' + esc(dish.id) + '">' + esc(dish.title) + '</h3>' +
          '<div class="prato-cena">' +
            '<figure class="prato-video">' +
              '<video muted loop playsinline preload="none" disablepictureinpicture width="960" height="540" ' +
                'poster="' + esc(dish.poster) + '" src="' + esc(dish.video) + '" aria-label="' + esc(dish.alt) + '"></video>' +
              '<button class="video-toggle" type="button" data-video-toggle aria-label="Tocar animação">&#9654;</button>' +
            '</figure>' +
            '<div class="prato-vinhos' + (wines.length === 1 ? ' is-single' : '') + '">' + wines.map(cardTemplate).join('') + '</div>' +
          '</div>' +
        '</section>';
    }).join('');
  }

  var dishObserver = null;

  // O navegador pode recusar tocar (economia de bateria, por exemplo): a capa
  // continua na tela e o botão permite tentar de novo.
  function playVideo(video) {
    var playing = video.play();
    if (playing && playing.catch) playing.catch(function () {});
  }

  function syncVideoButton(video) {
    var button = video.parentNode.querySelector('[data-video-toggle]');
    button.innerHTML = video.paused ? '&#9654;' : '&#10074;&#10074;';
    button.setAttribute('aria-label', video.paused ? 'Tocar animação' : 'Pausar animação');
  }

  function toggleDishVideo(button) {
    var video = button.parentNode.querySelector('video');
    if (video.paused) { delete video.dataset.stopped; playVideo(video); return; }
    // quem pausou não quer que volte sozinho ao rolar a página
    video.dataset.stopped = 'true';
    video.pause();
  }

  // Cada animação só baixa e toca quando aparece na tela, e para quando sai. Quem
  // pediu menos movimento no aparelho vê a capa e toca se quiser.
  function initDishVideos() {
    if (dishObserver) { dishObserver.disconnect(); dishObserver = null; }
    var videos = $$('#colecao-grid video');
    videos.forEach(function (video) {
      video.muted = true; // sem isso o navegador não deixa começar sozinho
      video.addEventListener('play', function () { syncVideoButton(video); });
      video.addEventListener('pause', function () { syncVideoButton(video); });
    });
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!videos.length || calm || typeof IntersectionObserver === 'undefined') return;
    dishObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var video = entry.target;
        if (!entry.isIntersecting) video.pause();
        else if (!video.dataset.stopped) playVideo(video);
      });
    }, { threshold: 0.35 });
    videos.forEach(function (video) { dishObserver.observe(video); });
  }

  function routeCollection() {
    var collection = currentCollection();
    if (collection) {
      resetFilterInputs();
      showCollection(collection);
      window.scrollTo(0, 0);
      return;
    }
    var f = currentFilters();
    if (!f.query && !f.country && !f.grape) showCatalogView();
  }

  function initCollections() {
    renderBanners();

    $('#colecao-view').addEventListener('click', function (event) {
      if (event.target.closest('#colecao-back')) {
        event.preventDefault();
        window.location.hash = '';
        return;
      }
      var videoButton = event.target.closest('[data-video-toggle]');
      if (videoButton) { toggleDishVideo(videoButton); return; }
      handleCatalogClick(event);
    });

    window.addEventListener('hashchange', routeCollection);
    routeCollection();
  }

  // ------------------------------------------------------------- pesquisa ---
  function currentFilters() {
    return {
      query: $('#wine-search').value.trim(),
      country: $('#filter-country').value,
      grape: $('#filter-grape').value
    };
  }

  function showResults(filters) {
    var matches = Catalog.filterWines(filters, state.stock);
    var grid = $('#search-results-grid');
    var count = $('#search-results-count');
    var empty = $('#search-empty');

    $('#tabs').hidden = true;
    $('#catalog').hidden = true;
    $('#harmonizacoes').hidden = true;
    $('#colecao-banners').hidden = true;
    $('#colecao-view').hidden = true;
    $('#search-results').hidden = false;
    leaveCollectionHash();

    empty.hidden = matches.length > 0;
    count.textContent = matches.length ? matches.length + ' rótulo(s) encontrado(s)' : '';
    grid.innerHTML = matches.map(cardTemplate).join('');
    applyStockToCards();
  }

  function showCatalogView() {
    $('#tabs').hidden = false;
    $('#catalog').hidden = false;
    $('#harmonizacoes').hidden = false;
    $('#colecao-banners').hidden = !$('#colecao-banners').children.length;
    $('#colecao-view').hidden = true;
    $('#search-results').hidden = true;
    leaveCollectionHash();
  }

  // Ponto único: busca por nome, país e uva se combinam (E). Sem nenhum filtro
  // ativo, volta para a vitrine por categorias.
  function applyFilters() {
    var f = currentFilters();
    $('#search-clear').hidden = !f.query;
    $('#filter-country').classList.toggle('is-set', !!f.country);
    $('#filter-grape').classList.toggle('is-set', !!f.grape);

    if (!f.query && !f.country && !f.grape) { showCatalogView(); return; }

    var wasHidden = $('#search-results').hidden;
    showResults(f);
    // Quem escolhe um filtro lá embaixo na página precisa ver o resultado.
    if (wasHidden) window.scrollTo(0, 0);
  }

  function resetFilterInputs() {
    $('#wine-search').value = '';
    $('#filter-country').value = '';
    $('#filter-grape').value = '';
    $('#search-clear').hidden = true;
    $('#filter-country').classList.remove('is-set');
    $('#filter-grape').classList.remove('is-set');
  }

  function clearAllFilters() {
    resetFilterInputs();
    applyFilters();
  }

  // Preenche (ou preenche de novo) as opções de um filtro, mantendo a escolha do
  // cliente enquanto ela ainda existir. Devolve false se a escolha sumiu porque
  // todos os vinhos dela esgotaram.
  function fillFilterOptions(select, options) {
    var chosen = select.value;
    while (select.options.length > 1) select.remove(1);
    options.forEach(function (opt) {
      var el = document.createElement('option');
      el.value = opt.value;
      el.textContent = opt.value + ' (' + opt.count + ')';
      select.appendChild(el);
    });
    select.value = chosen;
    return select.value === chosen;
  }

  function fillFilters() {
    var facets = Catalog.facets(state.stock);
    var countryKept = fillFilterOptions($('#filter-country'), facets.countries);
    var grapeKept = fillFilterOptions($('#filter-grape'), facets.grapes);
    return countryKept && grapeKept;
  }

  function initSearch() {
    var input = $('#wine-search');
    var clearBtn = $('#search-clear');
    var results = $('#search-results');

    fillFilters();

    input.addEventListener('input', applyFilters);
    $('#filter-country').addEventListener('change', applyFilters);
    $('#filter-grape').addEventListener('change', applyFilters);

    // O "×" do campo limpa só o texto; os filtros de país/uva continuam.
    clearBtn.addEventListener('click', function () {
      input.value = '';
      applyFilters();
      input.focus();
    });

    $('#filters-clear').addEventListener('click', clearAllFilters);

    results.addEventListener('click', function (event) {
      if (event.target.closest('#search-clear-inline')) {
        clearAllFilters();
        input.focus();
        return;
      }
      handleCatalogClick(event);
    });
  }

  var scrollSpy = null;

  function initScrollSpy() {
    if (scrollSpy) { scrollSpy.disconnect(); scrollSpy = null; }
    var sections = $$('.category');
    if (!sections.length || typeof IntersectionObserver === 'undefined') return;

    function activate(id) {
      $$('.tab').forEach(function (tab) { tab.classList.toggle('active', tab.dataset.target === id); });
    }

    scrollSpy = new IntersectionObserver(function (entries) {
      var visible = entries
        .filter(function (e) { return e.isIntersecting; })
        .sort(function (a, b) { return b.intersectionRatio - a.intersectionRatio; })[0];
      if (visible) activate(visible.target.id);
    }, { rootMargin: '-130px 0px -55% 0px', threshold: [0, 0.15, 0.4, 0.75] });

    sections.forEach(function (section) { scrollSpy.observe(section); });
  }

  // -------------------------------------------------------- modal produto ---
  function pairingTemplate(wine) {
    return '' +
      '<div class="pairing">' +
        '<img src="' + esc(wine.image) + '" alt="' + esc(wine.name) + '" loading="lazy" width="46" height="46">' +
        '<div class="pairing-info">' +
          '<div class="pairing-name">' + esc(wine.name) + '</div>' +
          '<div class="pairing-price">' + money(wine.price) + '</div>' +
        '</div>' +
        '<button class="btn btn-gold" type="button" data-quick-add="' + esc(wine.slug) + '">Adicionar</button>' +
      '</div>';
  }

  function openProductModal(slug) {
    var wine = Catalog.findBySlug(slug);
    if (!wine) return;
    state.modalSlug = slug;

    var img = $('#pm-img');
    img.src = wine.image;
    img.alt = 'Garrafa de ' + wine.name;
    $('#pm-name').textContent = wine.name;
    $('#pm-meta').textContent = wine.category + ' · ' + wine.country + ' · ' + wine.grape;
    $('#pm-desc').textContent = wine.description;
    $('#pm-price').innerHTML = modalPriceHtml(wine);
    $('#pm-qty').textContent = '1';

    var abvEl = $('#pm-abv');
    if (typeof wine.abv === 'number') {
      abvEl.hidden = false;
      abvEl.textContent = 'Teor alcoólico: ' + formatAbv(wine.abv);
    } else {
      abvEl.hidden = true;
    }

    var foodPairings = Array.isArray(wine.pairings) ? wine.pairings : [];
    $('#pm-food-pairings').hidden = foodPairings.length === 0;
    $('#pm-food-pairing-icons').innerHTML = foodPairings.map(function (p) {
      return '<span class="food-pairing-icon" title="' + esc(p) + '">' +
        '<span aria-hidden="true">' + Catalog.pairingIcon(p) + '</span>' +
        '<span class="food-pairing-label">' + esc(p) + '</span>' +
      '</span>';
    }).join('');

    var soldOut = stockOf(slug) === 0;
    $('#pm-soldout').hidden = !soldOut;
    $('#pm-note-field').hidden = soldOut;
    $('#pm-actions').hidden = soldOut;

    var existing = findCartItem(slug);
    $('#pm-note').value = existing && existing.note ? existing.note : '';

    var pairings = Catalog.suggestPairings(slug, 3)
      .filter(function (w) { return w.slug !== slug && stockOf(w.slug) !== 0; })
      .slice(0, 2);
    $('#pm-pairings').hidden = pairings.length === 0;
    $('#pm-pairing-list').innerHTML = pairings.map(pairingTemplate).join('');

    track('view_item', { currency: 'BRL', value: wine.price, items: trackItems([{ slug: wine.slug, name: wine.name, price: wine.price, qty: 1 }]) });
    openOverlay($('#product-modal'));
  }

  function initProductModal() {
    var modal = $('#product-modal');

    $('#pm-close').addEventListener('click', function () { closeOverlay(modal); });
    modal.addEventListener('click', function (event) {
      if (event.target === modal) closeOverlay(modal);
    });

    $('#pm-stepper').addEventListener('click', function (event) {
      var btn = event.target.closest('[data-step]');
      if (!btn) return;
      var label = $('#pm-qty');
      var limit = Math.max(1, maxQty(state.modalSlug));
      var wanted = (parseInt(label.textContent, 10) || 1) + parseInt(btn.dataset.step, 10);
      if (wanted > limit) toast(stockMessage(Catalog.findBySlug(state.modalSlug).name, limit));
      label.textContent = String(Math.max(1, Math.min(limit, wanted)));
    });

    $('#pm-add').addEventListener('click', function () {
      addToCart(state.modalSlug, parseInt($('#pm-qty').textContent, 10) || 1, $('#pm-note').value.trim());
      closeOverlay(modal);
    });

    $('#pm-pairing-list').addEventListener('click', function (event) {
      var btn = event.target.closest('[data-quick-add]');
      if (!btn) return;
      addToCart(btn.dataset.quickAdd, 1, '');
    });
  }

  // ----------------------------------------------------- estoque na vitrine ---
  function applyStockToCards() {
    $$('.card[data-slug]').forEach(function (card) {
      var soldOut = stockOf(card.dataset.slug) === 0;
      card.classList.toggle('is-soldout', soldOut);
      $$('[data-add], [data-step]', card).forEach(function (btn) { btn.disabled = soldOut; });
    });
  }

  // Aplica o estoque atual: marca esgotados na vitrine e ajusta o carrinho
  // (tira o que esgotou, reduz o que passou do estoque) avisando o cliente.
  // A lista de vinhos esgotados mudou (um acabou, ou voltou ao estoque): pinta de
  // novo a vitrine, as opções dos filtros e a tela que o cliente está vendo. Sem
  // mudança na lista não mexe em nada, para a página não pular à toa.
  function soldOutSignature() {
    return Catalog.MENU.filter(function (w) { return Catalog.isSoldOut(w.slug, state.stock); })
      .map(function (w) { return w.slug; }).join(',');
  }

  function refreshWinesOnStockChange() {
    var signature = soldOutSignature();
    if (signature === state.soldOutSignature) return;
    state.soldOutSignature = signature;

    paintCatalog();
    var filtersKept = fillFilters();
    var collection = $('#colecao-view').hidden ? undefined : currentCollection();
    if (collection) { showCollection(collection); return; }
    // applyFilters volta para a vitrine quando não há filtro, e refaz a busca
    // quando há; se o filtro escolhido sumiu (acabou tudo dele) ele já foi limpo.
    if (!filtersKept || !$('#search-results').hidden) applyFilters();
  }

  function refreshStockUI() {
    refreshWinesOnStockChange();
    applyStockToCards();
    var notes = [];
    state.cart = state.cart.filter(function (item) {
      var limit = maxQty(item.slug);
      if (limit <= 0) { notes.push(stockMessage(item.name, 0)); return false; }
      if (item.qty > limit) { notes.push(stockMessage(item.name, limit)); item.qty = limit; }
      return true;
    });
    if (notes.length) {
      afterCartChange();
      toast('Ajustamos seu carrinho: ' + notes[0] + (notes.length > 1 ? ' (e mais ' + (notes.length - 1) + ')' : ''));
    }
  }

  function applyWines(wines) {
    var list = Array.isArray(wines) ? wines : [];
    var signature = JSON.stringify(list);
    if (signature === winesSignature) return;
    winesSignature = signature;
    Catalog.applyOverrides(list);
    writeJSON(WINES_KEY, list);

    var before = JSON.stringify(state.cart);
    state.cart = sanitizeCart(state.cart); // preços e nomes passam a ser os novos
    if (JSON.stringify(state.cart) !== before) afterCartChange();
    state.soldOutSignature = null; // força repintar a vitrine e a tela atual
    refreshStockUI();
    var modalWine = state.modalSlug && !$('#product-modal').hidden && Catalog.findBySlug(state.modalSlug);
    if (modalWine) $('#pm-price').innerHTML = modalPriceHtml(modalWine);
    flushDeepLink();
  }

  function loadWines() {
    return fetch('/api/stock?resource=wines', { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('http ' + res.status)); })
      .then(function (data) { applyWines(data.wines); })
      .catch(function () { /* fica com o que já sabe; o servidor confere no pedido */ });
  }

  // O preço subiu no painel depois que a loja foi aberta (409): mostra o novo e
  // deixa o cliente conferir antes de enviar de novo.
  function handlePriceChanged(items) {
    items.forEach(function (changed) {
      var line = findCartItem(changed.slug);
      if (line) line.price = changed.price;
    });
    var lines = items.map(function (i) { return i.name + ' agora custa ' + money(i.price); });
    showFormErrors([], 'O preço mudou enquanto você comprava: ' + lines.join('; ') + '. Confira o total e envie de novo.');
    afterCartChange();
    loadWines();
  }

  function loadStock() {
    return fetch('/api/stock', { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('http ' + res.status)); })
      .then(function (map) { state.stock = map; refreshStockUI(); })
      .catch(function () { /* sem estoque local: o servidor ainda barra o pedido */ });
  }

  // O servidor recusou o pedido por falta de estoque (409): mostra o que mudou,
  // ajusta o carrinho e deixa o cliente revisar antes de enviar de novo.
  function handleOutOfStock(items) {
    if (!state.stock) state.stock = {};
    items.forEach(function (i) { state.stock[i.slug] = i.available; });
    var lines = items.map(function (i) {
      return i.available > 0 ? i.name + ' (restam ' + i.available + ')' : i.name + ' (esgotado)';
    });
    showFormErrors([], 'Ops! Alguém levou antes de você: ' + lines.join('; ') + '. Ajustamos seu carrinho — confira e envie de novo.');
    refreshStockUI();
    if (!state.cart.length) closeOverlay($('#checkout-sheet'));
    loadStock();
  }

  // ---------------------------------------------------- interruptor da promoção --
  // O painel liga/desliga a Black Friday. A vitrine pergunta ao abrir e ao voltar
  // para a aba; se a pergunta falhar, fica como estava (o servidor é quem cobra).
  function updateCardPrices() {
    var cards = document.querySelectorAll('.card[data-slug]');
    Array.prototype.forEach.call(cards, function (card) {
      var wine = Catalog.findBySlug(card.dataset.slug);
      var holder = card.querySelector('.card-price, .card-promo');
      if (wine && holder) holder.outerHTML = priceHtml(wine);
    });
  }

  function updatePayOptionTexts() {
    var base = { pix: 'Confirmação rápida, chave copia-e-cola', card: 'Checkout seguro do Mercado Pago' };
    ['pix', 'card'].forEach(function (method) {
      var el = $('#pay-sub-' + method);
      if (el) el.textContent = base[method] + (state.promo ? ' · ' + promoPct(method) + '% de desconto na Black Friday' : '');
    });
  }

  function applyPromoState(on) {
    if (on === state.promo) return;
    state.promo = on;
    updateCardPrices();
    updatePayOptionTexts();
    renderBanners();
    routeCollection();
    renderCart();
    renderCheckoutSummary();
    if (state.modalSlug && !$('#product-modal').hidden) $('#pm-price').innerHTML = modalPriceHtml(Catalog.findBySlug(state.modalSlug));
  }

  function loadPromo() {
    return fetch('/api/stock?resource=promo', { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('http ' + res.status)); })
      .then(function (data) { applyPromoState(data.blackFriday === true); })
      .catch(function () { /* mantém o que já está na tela */ });
  }

  function initPromo() {
    loadPromo();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) loadPromo(); });
  }

  function initStock() {
    loadStock();
    loadWines();
    // Voltou para a aba depois de um tempo: estoque e preços podem ter mudado.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      loadStock();
      loadWines();
    });
  }

  // ------------------------------------------------------- carrinho / fab ---
  function renderFab() {
    var count = cartCount();
    $('#fab-count').textContent = String(count);
    $('#fab-total').textContent = money(subtotal());
    $('#cart-fab').setAttribute('aria-label', 'Abrir carrinho: ' + count + ' item(s), ' + money(subtotal()));
  }

  function cartItemTemplate(item) {
    var wine = Catalog.findBySlug(item.slug) || {};
    return '' +
      '<div class="cart-item" data-slug="' + esc(item.slug) + '">' +
        '<img src="' + esc(wine.image || '') + '" alt="' + esc(item.name) + '" loading="lazy" width="56" height="56">' +
        '<div class="cart-item-info">' +
          '<div class="cart-item-name">' + esc(item.name) + '</div>' +
          (item.note ? '<div class="cart-item-note">Obs.: ' + esc(item.note) + '</div>' : '') +
          '<div class="cart-item-row">' +
            '<div class="stepper">' +
              '<button type="button" data-cart-step="-1" aria-label="Diminuir">&minus;</button>' +
              '<span class="qty">' + item.qty + '</span>' +
              '<button type="button" data-cart-step="1" aria-label="Aumentar">+</button>' +
            '</div>' +
            '<span class="cart-item-sub">' + money(item.price * item.qty) + '</span>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function crossSellWines() {
    if (!state.cart.length) return [];
    var top = state.cart.slice().sort(function (a, b) { return (b.price * b.qty) - (a.price * a.qty); })[0];
    var inCart = state.cart.map(function (i) { return i.slug; });
    return Catalog.suggestPairings(top.slug, 6)
      .filter(function (w) { return inCart.indexOf(w.slug) === -1 && stockOf(w.slug) !== 0; })
      .slice(0, 2);
  }

  function renderFreeShipping() {
    var progress = Pricing.freeShippingProgress(payableSubtotal());
    var box = $('#freeship');
    box.classList.toggle('is-free', progress.qualifies);
    $('#freeship-text').innerHTML = progress.qualifies
      ? '🎉 Você ganhou entrega grátis!'
      : 'Faltam <strong>' + money(progress.remaining) + '</strong> para frete grátis';
    $('#freeship-fill').style.width = Math.min(100, Math.max(0, progress.percent)) + '%';
  }

  function renderCart() {
    var list = $('#cart-items');
    if (!state.cart.length) {
      list.innerHTML = '<div class="cart-empty"><div class="big">🍷</div><p>Seu carrinho está vazio.</p><p>Escolha um rótulo para começar.</p></div>';
    } else {
      list.innerHTML = state.cart.map(cartItemTemplate).join('');
    }

    renderFreeShipping();

    var suggestions = crossSellWines();
    $('#cross-sell').hidden = suggestions.length === 0;
    $('#cross-sell-list').innerHTML = suggestions.map(pairingTemplate).join('');

    renderCartTotals();
    $('#btn-checkout').disabled = state.cart.length === 0;
  }

  // Rodapé do carrinho: subtotal e, com a Black Friday ligada e vinhos da
  // promoção no carrinho, o desconto da forma de pagamento escolhida.
  function renderCartTotals() {
    var discount = state.promo ? Promocao.promoDiscount(state.cart, state.paymentMethod) : 0;
    var showPromo = discount > 0;
    $('#cart-subtotal').textContent = money(subtotal());
    $('#cart-subtotal-line').classList.toggle('total', !showPromo);
    $('#cart-promo-line').hidden = !showPromo;
    $('#cart-payable-line').hidden = !showPromo;
    $('#cart-promo-hint').hidden = !showPromo;
    if (!showPromo) return;
    var method = state.paymentMethod;
    var other = method === 'pix' ? 'card' : 'pix';
    $('#cart-promo-label').textContent = 'Desconto Black Friday (' + promoMethodLabel(method) + ' −' + promoPct(method) + '%)';
    $('#cart-promo-amount').textContent = '− ' + money(discount);
    $('#cart-payable').textContent = money(payableSubtotal());
    $('#cart-promo-hint').textContent = 'Valor para pagamento no ' + promoMethodLabel(method) + '. No ' + promoMethodLabel(other) +
      ' o desconto é de ' + promoPct(other) + '%. Você escolhe ao finalizar o pedido.';
  }

  function initCart() {
    var drawer = $('#cart-drawer');

    $('#cart-fab').addEventListener('click', function () {
      renderCart();
      openOverlay(drawer);
    });
    $('#cart-close').addEventListener('click', function () { closeOverlay(drawer); });
    drawer.addEventListener('click', function (event) { if (event.target === drawer) closeOverlay(drawer); });

    $('#cart-items').addEventListener('click', function (event) {
      var btn = event.target.closest('[data-cart-step]');
      if (!btn) return;
      var row = btn.closest('.cart-item');
      var item = findCartItem(row.dataset.slug);
      if (!item) return;
      setCartQty(item.slug, item.qty + parseInt(btn.dataset.cartStep, 10));
    });

    $('#cross-sell-list').addEventListener('click', function (event) {
      var btn = event.target.closest('[data-quick-add]');
      if (btn) addToCart(btn.dataset.quickAdd, 1, '');
    });

    $('#btn-checkout').addEventListener('click', function () {
      closeOverlay(drawer);
      openCheckout();
    });
  }

  // ------------------------------------------------------------- checkout ---
  function currentFreightCost() {
    if (state.freight.quoted) return state.freight.cost || 0;
    // Prévia local até o CEP ser informado; a API é a fonte de verdade.
    return Pricing.fallbackFreight(payableSubtotal()).cost;
  }

  function currentTotals() {
    return Pricing.computeTotals(state.cart, state.coupon.valid ? state.coupon.code : null, currentFreightCost(), promoOption());
  }

  function totalsLinesHtml(totals) {
    var html = '<div class="totals-line"><span>Subtotal</span><span>' + money(totals.subtotal) + '</span></div>';
    if (totals.promoDiscount > 0) {
      html += '<div class="totals-line discount"><span>Desconto Black Friday (' + promoMethodLabel(state.paymentMethod) + ' −' + promoPct(state.paymentMethod) + '%)</span><span>− ' + money(totals.promoDiscount) + '</span></div>';
    }
    if (totals.discount > 0) {
      html += '<div class="totals-line discount"><span>Desconto (' + esc(totals.couponCode) + ')</span><span>− ' + money(totals.discount) + '</span></div>';
    }
    var freightLabel = totals.freight === 0 ? '<span class="free-tag">Grátis!</span>' : money(totals.freight);
    html += '<div class="totals-line"><span>Frete</span><span>' + freightLabel + '</span></div>';
    html += '<div class="totals-line total"><span>Total</span><span>' + money(totals.total) + '</span></div>';
    return html;
  }

  function renderCheckoutSummary() {
    var body = $('#co-summary');
    if (!body) return;
    body.innerHTML = state.cart.map(function (item) {
      return '<div class="sh-summary-line"><span>' + item.qty + '× ' + esc(item.name) +
        (item.note ? ' <em>(' + esc(item.note) + ')</em>' : '') +
        '</span><span>' + money(item.price * item.qty) + '</span></div>';
    }).join('');
    $('#co-totals').innerHTML = totalsLinesHtml(currentTotals());
  }

  function prefillFromLastOrder() {
    var last = readJSON(LAST_ORDER_KEY, null);
    if (!last) return;
    if (last.fullName && !$('#f-name').value) $('#f-name').value = last.fullName;
    // O telefone é guardado só com dígitos; reaplica a máscara ao preencher.
    if (last.phone && !$('#f-phone').value) $('#f-phone').value = maskPhone(String(last.phone));
    if (last.address) {
      ['cep', 'street', 'number', 'complement', 'neighborhood', 'city', 'state'].forEach(function (field) {
        var input = $('#f-' + field);
        if (input && last.address[field] && !input.value) input.value = last.address[field];
      });
    }
  }

  function openCheckout() {
    if (!state.cart.length) { toast('Seu carrinho está vazio'); return; }
    prefillFromLastOrder();
    renderCheckoutSummary();
    openOverlay($('#checkout-sheet'));
    track('begin_checkout', { currency: 'BRL', value: subtotal(), items: trackItems(state.cart) });
    // CEP que veio preenchido do último pedido também precisa ser cotado.
    if (!state.freight.quoted) quoteFreight();
  }

  function maskCPF(value) {
    var d = value.replace(/\D/g, '').slice(0, 11);
    if (d.length > 9) return d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-' + d.slice(9);
    if (d.length > 6) return d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6);
    if (d.length > 3) return d.slice(0, 3) + '.' + d.slice(3);
    return d;
  }

  function maskPhone(value) {
    var d = value.replace(/\D/g, '').slice(0, 11);
    if (d.length > 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
    if (d.length > 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    if (d.length > 2) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
    return d;
  }

  function maskCEP(value) {
    var d = value.replace(/\D/g, '').slice(0, 8);
    return d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d;
  }

  // Número do último pedido de cotação: resposta atrasada de um carrinho antigo
  // não pode sobrescrever a do carrinho atual.
  var freightRequest = 0;

  function quoteFreight() {
    var request = ++freightRequest;
    var cepInput = $('#f-cep');
    var hint = $('#freight-hint');
    var cep = cepInput.value.replace(/\D/g, '');
    if (cep.length !== 8) {
      state.freight = { cost: null, free: false, quoted: false };
      hint.className = 'field-hint';
      hint.textContent = cep.length ? 'CEP incompleto.' : '';
      renderCheckoutSummary();
      return;
    }

    hint.className = 'field-hint';
    hint.textContent = 'Calculando frete…';

    fetch('/api/freight-quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // o mesmo valor que o servidor usa para o frete grátis (já com desconto)
      body: JSON.stringify({ cep: cepInput.value, subtotal: payableSubtotal(), bottles: cartCount() })
    })
      .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('http ' + res.status)); })
      .then(function (quote) {
        if (request !== freightRequest) return;
        state.freight = { cost: quote.cost, free: !!quote.free, quoted: true };
        hint.className = 'field-hint ' + (quote.free ? 'ok' : '');
        hint.textContent = quote.free ? 'Frete: Grátis!' : 'Frete: ' + money(quote.cost);
        renderCheckoutSummary();
      })
      .catch(function () {
        if (request !== freightRequest) return;
        var fallback = Pricing.fallbackFreight(payableSubtotal());
        state.freight = { cost: fallback.cost, free: fallback.free, quoted: true };
        hint.className = 'field-hint';
        hint.textContent = 'Não foi possível cotar agora. Frete estimado: ' + (fallback.free ? 'Grátis!' : money(fallback.cost));
        renderCheckoutSummary();
      });
  }

  // O servidor calculou um frete maior do que o que estava na tela: mostra o novo
  // valor e deixa o cliente conferir antes de enviar de novo.
  function handleFreightChanged(cost) {
    freightRequest++; // uma cotação ainda em andamento não pode desfazer isto
    state.freight = { cost: cost, free: cost === 0, quoted: true };
    var hint = $('#freight-hint');
    hint.className = 'field-hint';
    hint.textContent = 'Frete: ' + money(cost);
    renderCheckoutSummary();
    showFormErrors([], 'O frete para o seu CEP é ' + money(cost) + '. Atualizamos o total: confira e envie de novo.');
  }

  function applyCouponFromInput() {
    var code = $('#f-coupon').value;
    var hint = $('#coupon-hint');
    if (!code.trim()) {
      state.coupon = { code: null, valid: false };
      hint.className = 'field-hint';
      hint.textContent = '';
      renderCheckoutSummary();
      return;
    }
    // Com a Black Friday ligada o cupom não acumula: só vale para os vinhos fora dela.
    var base = Pricing.couponBase(state.cart, promoOption());
    var result = Pricing.applyCoupon(base, code);
    var blocked = state.promo && result.valid && base === 0 && subtotal() > 0;
    state.coupon = { code: result.code, valid: result.valid && !blocked };
    hint.className = 'field-hint ' + (result.valid && !blocked ? 'ok' : 'err');
    if (blocked) hint.textContent = 'Este cupom não vale para os vinhos da Black Friday.';
    else if (result.valid) hint.textContent = 'Cupom aplicado: −' + money(result.discount) + (state.promo && Promocao.promoSubtotal(state.cart) > 0 ? ' (não vale para os vinhos da Black Friday)' : '');
    else hint.textContent = 'Cupom inválido.';
    renderCheckoutSummary();
  }

  function setPaymentMethod(method) {
    state.paymentMethod = method;
    $('#pix-box').hidden = method !== 'pix';
    // O desconto da Black Friday muda com a forma de pagamento.
    renderCheckoutSummary();
    renderCart();
  }

  function readCustomer() {
    return {
      fullName: $('#f-name').value.trim(),
      birthDate: $('#f-birth').value,
      cpf: $('#f-cpf').value.trim(),
      phone: $('#f-phone').value.replace(/\D/g, ''),
      email: $('#f-email').value.trim()
    };
  }

  function readAddress() {
    return {
      street: $('#f-street').value.trim(),
      number: $('#f-number').value.trim(),
      complement: $('#f-complement').value.trim(),
      cep: $('#f-cep').value.trim(),
      neighborhood: $('#f-neighborhood').value.trim(),
      city: $('#f-city').value.trim(),
      state: $('#f-state').value.trim()
    };
  }

  // Espelha lib/orders-service.js#validateOrderPayload (o backend continua
  // sendo a fonte de verdade; isto é só para orientar o cliente antes do POST).
  function isAdult(birthDateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDateStr)) return false;
    var birth = new Date(birthDateStr);
    if (isNaN(birth.getTime())) return false;
    var today = new Date();
    var age = today.getUTCFullYear() - birth.getUTCFullYear();
    var monthDiff = today.getUTCMonth() - birth.getUTCMonth();
    var dayDiff = today.getUTCDate() - birth.getUTCDate();
    if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) age -= 1;
    return age >= 18;
  }

  function validateLocally(payload) {
    var errors = [];
    var c = payload.customer;
    if (!c.fullName) errors.push('fullName');
    if (!isAdult(c.birthDate)) errors.push('birthDate');
    if (!/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(c.cpf)) errors.push('cpf');
    if (!/^\d{10,11}$/.test(c.phone)) errors.push('phone');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) errors.push('email');

    if (payload.delivery.type === 'delivery') {
      var a = payload.delivery.address || {};
      ['street', 'number', 'neighborhood', 'city', 'state'].forEach(function (field) {
        if (!a[field]) errors.push(field);
      });
      if (!/^\d{5}-?\d{3}$/.test(a.cep || '')) errors.push('cep');
    }

    if (!payload.items.length) errors.push('items');
    if (['pix', 'card'].indexOf(payload.paymentMethod) === -1) errors.push('paymentMethod');
    return errors;
  }

  function showFormErrors(fields, headline) {
    var box = $('#form-errors');
    var unique = fields.filter(function (f, i) { return fields.indexOf(f) === i; });
    if (!unique.length && !headline) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = '<strong>' + esc(headline || 'Confira estes campos antes de enviar:') + '</strong>' +
      (unique.length ? '<ul>' + unique.map(function (f) { return '<li>' + esc(FIELD_LABELS[f] || f) + '</li>'; }).join('') + '</ul>' : '');
    box.hidden = false;

    $$('.field').forEach(function (field) { field.classList.remove('has-error'); });
    unique.forEach(function (f) {
      var input = $('#f-' + f) || $('#f-' + ({ fullName: 'name', birthDate: 'birth' }[f] || f));
      if (input && input.closest('.field')) input.closest('.field').classList.add('has-error');
    });
    box.scrollIntoView({ block: 'nearest' });
  }

  function buildPayload() {
    return {
      customer: readCustomer(),
      delivery: {
        type: 'delivery',
        address: readAddress(),
        freightCost: currentFreightCost()
      },
      items: state.cart.map(function (item) {
        // shownPrice: o servidor só usa para nunca cobrar mais do que o cliente viu.
        return { slug: item.slug, name: item.name, price: item.price, shownPrice: item.price, qty: item.qty, note: item.note || '' };
      }),
      couponCode: state.coupon.valid ? state.coupon.code : null,
      paymentMethod: state.paymentMethod
    };
  }

  function submitOrder(event) {
    event.preventDefault();
    var button = $('#btn-enviar');
    var payload = buildPayload();

    var localErrors = validateLocally(payload);
    if (localErrors.length) { showFormErrors(localErrors); return; }
    showFormErrors([]);

    button.disabled = true;
    button.textContent = 'Enviando…';

    fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          return { ok: res.ok, status: res.status, data: data };
        });
      })
      .then(function (result) {
        if (!result.ok) {
          if (result.status === 400 && Array.isArray(result.data.errors)) {
            showFormErrors(result.data.errors);
          } else if (result.status === 409 && result.data.error === 'freight_changed') {
            handleFreightChanged(result.data.freight);
          } else if (result.status === 409 && result.data.error === 'price_changed') {
            handlePriceChanged(result.data.items || []);
          } else if (result.status === 409 && result.data.error === 'out_of_stock') {
            handleOutOfStock(result.data.items || []);
          } else {
            showFormErrors([], 'Não foi possível registrar seu pedido agora. Tente novamente em instantes.');
          }
          return null;
        }
        return finishOrder(payload, result.data);
      })
      .catch(function () {
        showFormErrors([], 'Falha de conexão ao enviar o pedido. Verifique sua internet e tente de novo.');
      })
      .then(function () {
        button.disabled = false;
        button.textContent = 'Enviar pedido';
      });
  }

  function finishOrder(payload, order) {
    writeJSON(LAST_ORDER_KEY, {
      fullName: payload.customer.fullName,
      phone: payload.customer.phone,
      cart: state.cart.slice(),
      deliveryType: payload.delivery.type,
      address: payload.delivery.address
    });

    var snapshot = { payload: payload, order: order, items: state.cart.slice() };
    // "Pedido registrado": o pagamento (PIX ou cartão) ainda pode não ter sido feito.
    track('purchase', { currency: 'BRL', transaction_id: String(order.id), value: order.total, shipping: order.freight, items: trackItems(state.cart) });

    if (payload.paymentMethod !== 'card') {
      completeOrderUI(snapshot, null);
      return null;
    }

    return fetch('/api/create-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Só o id: total e itens vêm do banco no servidor, para que nada aqui
      // possa alterar o valor cobrado.
      body: JSON.stringify({ orderId: order.id })
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          return { ok: res.ok, data: data };
        });
      })
      .then(function (result) {
        var data = result.data;
        if (result.ok && data && data.configured && data.initPoint) {
          // Salvo antes de sair da página: initMercadoPagoReturn() reconstrói
          // a confirmação com isso quando o cliente voltar do Mercado Pago.
          writeJSON(PENDING_MP_KEY, snapshot);
          window.location.href = data.initPoint;
          return null;
        }
        // result.ok + configured:false => cartão realmente ainda não configurado.
        // !result.ok (ex: 502 do Mercado Pago) => falha real e temporária, não "não configurado".
        var cardWarning = result.ok
          ? 'Pagamento por cartão em configuração, escolha PIX por enquanto.'
          : 'Não foi possível iniciar o pagamento por cartão agora. Use o PIX abaixo, ou tente novamente mais tarde.';
        completeOrderUI(snapshot, cardWarning);
        return null;
      })
      .catch(function () {
        completeOrderUI(snapshot, 'Não foi possível iniciar o pagamento por cartão agora. Use o PIX abaixo, ou tente novamente mais tarde.');
        return null;
      });
  }

  function completeOrderUI(snapshot, cardWarning) {
    var order = snapshot.order;
    var payload = snapshot.payload;

    $('#cf-number').textContent = '#' + order.id;

    var itemsHtml = snapshot.items.map(function (item) {
      return '<div class="sh-summary-line"><span>' + item.qty + '× ' + esc(item.name) +
        (item.note ? ' <em>(' + esc(item.note) + ')</em>' : '') +
        '</span><span>' + money(item.price * item.qty) + '</span></div>';
    }).join('');

    var a = payload.delivery.address;
    var deliveryHtml = esc(a.street + ', ' + a.number + (a.complement ? ' — ' + a.complement : '')) +
      '<br>' + esc(a.neighborhood + ' · ' + a.city + '/' + a.state) + '<br>CEP ' + esc(a.cep);

    $('#cf-summary').innerHTML =
      '<h3>Itens</h3>' + itemsHtml +
      '<h3 style="margin-top:14px">Valores</h3>' +
      '<div class="sh-summary-line"><span>Subtotal</span><span>' + money(order.subtotal) + '</span></div>' +
      (order.promoDiscount > 0 ? '<div class="sh-summary-line"><span>Desconto Black Friday (' + promoMethodLabel(payload.paymentMethod) + ')</span><span>− ' + money(order.promoDiscount) + '</span></div>' : '') +
      (order.discount > 0 ? '<div class="sh-summary-line"><span>Desconto (' + esc(order.couponCode) + ')</span><span>− ' + money(order.discount) + '</span></div>' : '') +
      '<div class="sh-summary-line"><span>Frete</span><span>' + (order.freight === 0 ? 'Grátis' : money(order.freight)) + '</span></div>' +
      '<div class="sh-summary-line"><span><strong>Total</strong></span><span><strong>' + money(order.total) + '</strong></span></div>' +
      '<h3 style="margin-top:14px">Entrega</h3>' +
      '<div class="sh-summary-line"><span>' + deliveryHtml + '</span></div>' +
      '<h3 style="margin-top:14px">Cliente</h3>' +
      '<div class="sh-summary-line"><span>' + esc(payload.customer.fullName) + '</span><span>' + esc(payload.customer.phone) + '</span></div>';

    var pixBox = $('#cf-pix');
    // Mostra a chave PIX também quando o pedido foi feito com Cartão mas o
    // pagamento por cartão não pôde ser iniciado (cardWarning) — nesse caso
    // o PIX é a única forma de pagamento que realmente funciona agora.
    if (payload.paymentMethod === 'pix' || cardWarning) {
      pixBox.hidden = false;
      $('#cf-pix-key').textContent = PIX_KEY;
      $('#cf-pix-amount').textContent = money(order.total);
    } else {
      pixBox.hidden = true;
    }

    var warn = $('#cf-card-warning');
    warn.hidden = !cardWarning;
    warn.textContent = cardWarning || '';

    state.cart = [];
    state.coupon = { code: null, valid: false };
    state.freight = { cost: null, free: false, quoted: false };
    persistCart();
    renderFab();
    renderCart();
    renderCheckoutSummary();

    closeOverlay($('#checkout-sheet'));
    $('#checkout-form').reset();
    showFormErrors([]);
    $('#coupon-hint').textContent = '';
    $('#freight-hint').textContent = '';
    setPaymentMethod('pix');

    $('#confirmation').hidden = false;
    refreshRepeatButton();
    lockScroll();
    window.scrollTo(0, 0);
  }

  function initCheckout() {
    var sheet = $('#checkout-sheet');

    $('#co-close').addEventListener('click', function () { closeOverlay(sheet); });
    sheet.addEventListener('click', function (event) { if (event.target === sheet) closeOverlay(sheet); });

    $('#f-cpf').addEventListener('input', function () { this.value = maskCPF(this.value); });
    $('#f-phone').addEventListener('input', function () { this.value = maskPhone(this.value); });
    $('#f-cep').addEventListener('input', function () { this.value = maskCEP(this.value); });
    $('#f-cep').addEventListener('blur', quoteFreight);
    $('#f-state').addEventListener('input', function () { this.value = this.value.toUpperCase().slice(0, 2); });

    $('#btn-coupon').addEventListener('click', applyCouponFromInput);
    $('#f-coupon').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); applyCouponFromInput(); }
    });

    $$('input[name="pay"]').forEach(function (radio) {
      radio.addEventListener('change', function () { setPaymentMethod(this.value); });
    });

    $$('[data-copy-pix]').forEach(function (btn) {
      btn.addEventListener('click', function () { copyPix(btn); });
    });

    $('#checkout-form').addEventListener('submit', submitOrder);

    $('#btn-back-store').addEventListener('click', function () {
      $('#confirmation').hidden = true;
      lockScroll();
    });

    setPaymentMethod('pix');
  }

  function copyPix(button) {
    var original = button.textContent;
    function done() {
      button.textContent = 'Copiado!';
      toast('Chave PIX copiada');
      setTimeout(function () { button.textContent = original; }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(PIX_KEY).then(done).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
    function fallbackCopy() {
      var temp = document.createElement('textarea');
      temp.value = PIX_KEY;
      temp.setAttribute('readonly', '');
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Copie a chave manualmente'); }
      document.body.removeChild(temp);
    }
  }

  // ------------------------------------------------- repetir último pedido --
  function refreshRepeatButton() {
    var last = readJSON(LAST_ORDER_KEY, null);
    var bar = $('#repeat-bar');
    bar.hidden = !(last && Array.isArray(last.cart) && last.cart.length);
  }

  function initRepeatOrder() {
    refreshRepeatButton();
    $('#btn-repeat').addEventListener('click', function () {
      var last = readJSON(LAST_ORDER_KEY, null);
      if (!last || !Array.isArray(last.cart)) return;
      var added = 0;
      // Passa por addToCart para respeitar o estoque de cada vinho.
      sanitizeCart(last.cart).forEach(function (item) {
        var before = cartCount();
        addToCart(item.slug, item.qty, item.note || '');
        added += cartCount() - before;
      });
      if (!added) { toast('Nada para repetir (sem estoque)'); return; }
      toast('Último pedido adicionado ao carrinho');
      renderCart();
      openOverlay($('#cart-drawer'));
    });
  }

  // ------------------------------------------------------------ deep link --
  function initDeepLink() {
    var slug = null;
    try { slug = new URLSearchParams(window.location.search).get('item'); } catch (e) { slug = null; }
    if (slug) state.pendingDeepLink = slug;
  }

  function flushDeepLink() {
    if (!ageConfirmed || !state.pendingDeepLink) return;
    var slug = state.pendingDeepLink;
    if (!Catalog.findBySlug(slug)) return; // vinho novo: tenta de novo quando a lista chegar
    state.pendingDeepLink = null;
    if (Catalog.isSoldOut(slug, state.stock)) return;
    openProductModal(slug);
  }

  // ------------------------------------------ retorno do Mercado Pago -------
  // O Mercado Pago devolve o cliente em /?pedido=X&pagamento=sucesso|falha|pendente
  // (back_urls montadas em lib/payment.js). Como o redirect recarrega a página,
  // o pedido é lido do snapshot salvo em finishOrder antes de sair daqui.
  var MP_WARNINGS = {
    falha: 'Pagamento não aprovado. Use o PIX abaixo, ou tente novamente mais tarde.',
    pendente: 'Pagamento em análise. Assim que for aprovado, seu pedido segue normalmente — guarde o número acima.'
  };

  // Sem o snapshot não há nada além da própria URL, e a URL não prova nada:
  // qualquer pessoa pode montar ?pedido=999&pagamento=sucesso e mandar para
  // outra. Por isso este caminho NUNCA afirma que o pagamento foi aprovado —
  // só o caminho com snapshot (gravado pelo finishOrder desta sessão) pode.
  var MP_STANDALONE_MESSAGE = 'Não conseguimos confirmar os detalhes deste pedido neste dispositivo. ' +
    'Se você acabou de pagar, guarde o número do pedido e entre em contato com a loja para confirmar.';

  function initMercadoPagoReturn() {
    var pedido = null;
    var pagamento = null;
    try {
      var params = new URLSearchParams(window.location.search);
      pedido = params.get('pedido');
      pagamento = params.get('pagamento');
    } catch (e) {
      return;
    }
    // Os dois parâmetros são obrigatórios: só o Mercado Pago devolve o cliente
    // com o par completo, e ?pedido=1 sozinho não deve abrir confirmação.
    if (!pedido || !pagamento) return;

    var snapshot = readJSON(PENDING_MP_KEY, null);
    // Usado uma vez só: recarregar a página não deve repetir a confirmação.
    try { localStorage.removeItem(PENDING_MP_KEY); } catch (e) { /* modo privado */ }

    var matches = snapshot && snapshot.order && snapshot.payload &&
      Array.isArray(snapshot.items) && pedido &&
      String(snapshot.order.id) === String(pedido);

    if (matches) {
      // Qualquer status fora de falha/pendente (inclusive 'sucesso') segue o
      // mesmo caminho do PIX aprovado: confirmação limpa, sem aviso.
      completeOrderUI(snapshot, MP_WARNINGS[pagamento] || null);
    } else {
      // Cliente voltou em outro navegador/dispositivo, limpou o localStorage —
      // ou a URL simplesmente não veio de um pedido feito aqui.
      showStandaloneConfirmation(pedido);
    }

    try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
  }

  function showStandaloneConfirmation(pedido) {
    $('#cf-number').textContent = pedido ? '#' + pedido : '#—';

    var warn = $('#cf-card-warning');
    // Mensagem neutra independente do valor de pagamento na URL, inclusive
    // 'sucesso': aqui não há nada que confirme o pagamento de fato.
    warn.textContent = MP_STANDALONE_MESSAGE;
    warn.hidden = false;

    // Sem snapshot não há valor a cobrar por PIX nem itens para listar.
    $('#cf-pix').hidden = true;
    $('#cf-summary').innerHTML =
      '<p style="opacity:.75">O resumo deste pedido não está disponível neste dispositivo. ' +
      'O número acima identifica seu pedido na loja.</p>';

    $('#confirmation').hidden = false;
    refreshRepeatButton();
    lockScroll();
    window.scrollTo(0, 0);
  }

  // ----------------------------------------------------------- PWA banner --
  function initPwaBanner() {
    var banner = $('#pwa-banner');
    var mq = window.matchMedia('(max-width: 768px)');

    function sync() {
      banner.hidden = !(state.deferredInstallPrompt && mq.matches && !state.pwaDismissed);
    }

    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      state.deferredInstallPrompt = event;
      sync();
    });

    if (mq.addEventListener) mq.addEventListener('change', sync);
    else if (mq.addListener) mq.addListener(sync);

    $('#pwa-install').addEventListener('click', function () {
      var prompt = state.deferredInstallPrompt;
      if (!prompt || typeof prompt.prompt !== 'function') { banner.hidden = true; return; }
      prompt.prompt();
      state.deferredInstallPrompt = null;
      banner.hidden = true;
    });

    $('#pwa-dismiss').addEventListener('click', function () {
      state.pwaDismissed = true;
      banner.hidden = true;
    });
  }

  // ----------------------------------------------------------------- init --
  function init() {
    if (!Catalog || !Pricing) {
      console.error('Catalog/Pricing não carregados — verifique a ordem dos <script>.');
      return;
    }
    $('#pix-key').textContent = PIX_KEY;
    // O valor do aviso do topo vem da mesma constante usada no cálculo do pedido.
    $('#promo-threshold').textContent = money(Pricing.FREE_SHIPPING_THRESHOLD);
    renderCatalog();
    initSearch();
    initHarmonization();
    initCollections();
    initProductModal();
    initCart();
    initCheckout();
    initRepeatOrder();
    initPwaBanner();
    initDeepLink();
    // O gate de idade vem ANTES do retorno do Mercado Pago: assim ele nunca
    // abre por cima de uma confirmação já na tela (initDeepLink continua antes
    // dele, que é quem consome o pendingDeepLink).
    initAgeGate();
    initMercadoPagoReturn();
    renderFab();
    renderCart();
    initStock();
    initPromo();

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      [$('#product-modal'), $('#cart-drawer'), $('#checkout-sheet')].forEach(function (el) {
        if (el && !el.hidden) closeOverlay(el);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.error('SW registration failed', err));
  });
}
