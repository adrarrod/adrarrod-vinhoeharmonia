// js/colecoes.js — banners da home: coleções temporárias de vinhos e avisos.
//
// Coleção (ex.: Halloween): tem banner na home; clicar nele abre index.html#slug,
// e a própria home mostra só os vinhos da coleção, com carrinho, estoque e popup
// iguais aos da vitrine.
// Aviso (`teaser: true`, ex.: uma promoção "em breve"): o título aparece em cima
// do banner e não há link nem página, porque ainda não há vinhos para mostrar.
//
// Para criar um banner novo: coloque as imagens em colecoes-img/ e acrescente um
// objeto a COLLECTIONS. `until` (YYYY-MM-DD) é o primeiro dia em que ele já NÃO
// aparece mais; sem `until`, fica no ar até ser removido daqui.
//
// `showWhen` amarra o banner ao interruptor da promoção (painel admin): 'promo-on'
// só aparece com a promoção ligada e 'promo-off' só com ela desligada. É assim que
// as ofertas da Black Friday só aparecem com ela ligada, sem novo deploy.
//
// `hidden: true`: a coleção não ganha banner na home, mas abre pelo endereço
// index.html#slug. Serve para conferir a página no ar antes de anunciar.
//
// `dishes`: a página é montada por pratos, cada um com uma animação ao lado dos
// vinhos que combinam com ele (ver a curadoria de Ano Novo abaixo).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Colecoes = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  // No navegador, js/promocao.js é carregado antes deste arquivo.
  const Promocao = typeof module === 'object' && module.exports
    ? require('./promocao.js')
    : (typeof self !== 'undefined' ? self : globalThis).Promocao;
  const pct = (rate) => Math.round(rate * 100) + '%';

  // Curadoria de Ano Novo: um prato por animação, com os vinhos que o acompanham.
  // A pasta natal-video/ e o nome NATAL_ vêm da curadoria de Natal, que usava os mesmos pratos.
  const dish = (id, title, alt, wines) => ({
    id, title, alt, wines, video: 'natal-video/' + id + '.mp4', poster: 'natal-video/' + id + '.jpg'
  });
  const NATAL_DISHES = [
    dish('peru', 'Peru Assado', 'Peru assado em uma mesa de festa, com taças de vinho',
      ['charming-rabbit-chardonnay', 'deinhard-green-label-riesling']),
    dish('picanha', 'Churrasco', 'Churrasco: picanha assando no espeto',
      ['mr-rabbit-tinto-pays-d-oc-igp-syrah', 'sutter-home']),
    dish('bacalhau', 'Bacalhau', 'Prato de bacalhau com acompanhamento, servido quente',
      ['herdade-do-gamito-tinto-alicante-bouschet', 'pescada-blend-verde']),
    dish('assado', 'Lombo', 'Lombo assado sendo fatiado',
      ['montana-de-chile-classic-chardonnay', 'miolo-wild-ganmay']),
    dish('salmao', 'Salmão', 'Filé de salmão grelhado com aspargos',
      ['mon-bouquet-de-provence', 'romanica-pinot-grigio']),
    dish('bolo', 'Bolo de Chocolate', 'Bolo de chocolate com chantilly e morango',
      ['martha-s-moscatel-do-douro', 'martha-s-porto-tawny'])
  ];

  const COLLECTIONS = [
    {
      slug: 'ano-novo',
      title: 'Curadoria de Ano Novo',
      intro: 'Os pratos da ceia de Réveillon e os vinhos que escolhemos para acompanhar cada um.',
      ctaText: 'Ver a curadoria',
      bannerAlt: 'Banner da curadoria de Ano Novo: fogos de artifício dourados e brancos sobre um céu azul-escuro e o ano 2027, com a frase Happy New Year; toque para ver os pratos e os vinhos',
      bannerDesktop: 'colecoes-img/ano-novo-desktop.jpg',
      bannerMobile: 'colecoes-img/ano-novo-mobile.jpg',
      dishes: NATAL_DISHES,
      wines: NATAL_DISHES.reduce((all, d) => all.concat(d.wines), [])
    },
    {
      slug: 'black-friday',
      showWhen: 'promo-on',
      title: 'Black Friday',
      intro: 'Dez vinhos com desconto de ' + pct(Promocao.BLACK_FRIDAY.rates.pix) + ' no PIX ou ' + pct(Promocao.BLACK_FRIDAY.rates.card) + ' no cartão de crédito. O desconto aparece no resumo do seu pedido, conforme a forma de pagamento que você escolher.',
      ctaText: 'Ver as ofertas',
      bannerAlt: 'Banner da Black Friday: toque para ver os vinhos em oferta',
      bannerDesktop: 'colecoes-img/black-friday-desktop.jpg',
      bannerMobile: 'colecoes-img/black-friday-mobile.jpg',
      wines: Promocao.BLACK_FRIDAY.wines.slice()
    }
  ];

  // Data local (do navegador) no formato YYYY-MM-DD, para comparar com `until`.
  function todayISO(date) {
    const d = date || new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function isActive(collection, date) {
    return !collection.until || todayISO(date) < collection.until;
  }

  // Aparece neste momento? `showWhen` olha o interruptor da promoção
  // (options.promo); sem opção informada, a promoção conta como desligada.
  function isShown(collection, options) {
    const promoOn = !!(options && options.promo === true);
    if (collection.showWhen === 'promo-on') return promoOn;
    if (collection.showWhen === 'promo-off') return !promoOn;
    return true;
  }

  // Banners a mostrar na home no dia dado (coleções e avisos).
  function activeCollections(date, list, options) {
    return (list || COLLECTIONS).filter((c) => !c.hidden && isActive(c, date) && isShown(c, options));
  }

  // Pratos de uma curadoria sem os vinhos esgotados; prato que ficou sem nenhum
  // vinho não aparece. Devolve cópias: a lista salva não muda.
  function availableDishes(collection, isSoldOut) {
    return (collection.dishes || [])
      .map((d) => Object.assign({}, d, { wines: d.wines.filter((slug) => !isSoldOut(slug)) }))
      .filter((d) => d.wines.length > 0);
  }

  // Coleção que pode ser aberta por index.html#slug. Aviso não tem página.
  function findActive(slug, date, list, options) {
    if (!slug) return undefined;
    return (list || COLLECTIONS).find((c) => c.slug === slug && !c.teaser && isActive(c, date) && isShown(c, options));
  }

  return { COLLECTIONS, todayISO, isActive, activeCollections, findActive, availableDishes };
});
