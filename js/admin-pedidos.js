// js/admin-pedidos.js — aba Pedidos: lançar uma venda feita direto com o cliente.
// Depende de window.Catalog, window.Vinhos e window.Admin (js/admin.js).
(function () {
  'use strict';

  const Admin = window.Admin;
  const Catalog = window.Catalog;
  const Vinhos = window.Vinhos;
  const $ = (id) => document.getElementById(id);
  const esc = Admin.escapeHtml;

  const form = $('order-form');
  const newButton = $('order-new');
  const search = $('order-search');
  const select = $('order-wine');
  const linesBox = $('order-lines');
  const errorsBox = $('order-errors');
  const submit = $('order-submit');
  const chargeFreight = $('order-charge-freight');
  const freightInput = $('order-freight');

  const FIELD_LABELS = {
    fullName: 'Nome do cliente', items: 'Vinhos (quantidade de 1 a 99 e preço preenchido)', deliveryType: 'Como o cliente recebe',
    freight: 'Valor do frete', paymentMethod: 'Pagamento', saleDate: 'Data da venda (não pode ser no futuro)'
  };

  let lines = []; // { slug, name, qty, price } — qty e price como foram digitados

  const today = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());

  const delivery = () => {
    const checked = form.querySelector('input[name="order-delivery"]:checked');
    return checked ? checked.value : '';
  };

  const qtyOf = (line) => Number(line.qty);
  const priceOf = (line) => Vinhos.parseNumber(line.price);
  const freightValue = () => (chargeFreight.checked ? Vinhos.parseNumber(freightInput.value) : 0);

  function wineOptions() {
    const query = search.value.trim();
    const wines = (query ? Catalog.searchByName(query) : Catalog.MENU.slice())
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    select.innerHTML = wines.length
      ? wines.map((w) => {
        const stock = Admin.vinhos.quantityOf(w.slug);
        const note = typeof stock === 'number' ? ' — ' + (stock > 0 ? stock + ' em estoque' : 'sem estoque') : '';
        return '<option value="' + esc(w.slug) + '">' + esc(w.name + note) + '</option>';
      }).join('')
      : '<option value="" disabled>Nenhum vinho encontrado</option>';
  }

  function updateTotals() {
    const subtotal = lines.reduce((sum, line) => {
      const value = priceOf(line) * qtyOf(line);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);
    const freight = Number.isFinite(freightValue()) ? freightValue() : 0;
    $('order-subtotal').textContent = Admin.formatMoney(subtotal);
    $('order-freight-total').textContent = Admin.formatMoney(freight);
    $('order-total').textContent = Admin.formatMoney(subtotal + freight);
  }

  function renderLines() {
    linesBox.innerHTML = lines.map((line, i) =>
      '<div class="order-line" data-line="' + i + '">' +
        '<span class="order-line-name">' + esc(line.name) + '</span>' +
        '<label>Qtd.<input type="number" min="1" max="99" step="1" inputmode="numeric" data-field="qty" value="' + esc(line.qty) + '"></label>' +
        '<label>Preço (R$)<input type="text" inputmode="decimal" data-field="price" value="' + esc(line.price) + '"></label>' +
        '<button class="btn btn-ghost stock-save" type="button" data-remove>Remover</button>' +
      '</div>').join('');
    updateTotals();
  }

  function addLine() {
    const wine = select.value && Catalog.findBySlug(select.value);
    if (!wine) { showErrors([], 'Escolha um vinho na lista.'); return; }
    showErrors([]);
    const line = lines.find((l) => l.slug === wine.slug);
    if (line) line.qty = String(qtyOf(line) + 1);
    else lines.push({ slug: wine.slug, name: wine.name, qty: '1', price: Number(wine.price).toFixed(2).replace('.', ',') });
    renderLines();
  }

  function showErrors(fields, message) {
    errorsBox.hidden = !message && !(fields && fields.length);
    if (errorsBox.hidden) { errorsBox.innerHTML = ''; return; }
    errorsBox.innerHTML = message
      ? esc(message)
      : '<strong>Confira antes de salvar:</strong><ul>' + fields.map((f) => '<li>' + esc(FIELD_LABELS[f] || f) + '</li>').join('') + '</ul>';
    errorsBox.scrollIntoView({ block: 'nearest' });
  }

  function syncVisibility() {
    $('order-address-field').hidden = delivery() === 'pickup';
    $('order-freight-field').hidden = !chargeFreight.checked;
    updateTotals();
  }

  function openForm() {
    form.reset();
    lines = [];
    form.querySelector('input[value="pickup"]').checked = true;
    $('order-date').value = today();
    $('order-date').max = today();
    showErrors([]);
    wineOptions();
    renderLines();
    syncVisibility();
    form.hidden = false;
    newButton.hidden = true;
    $('order-name').focus();
  }

  function closeForm() {
    form.hidden = true;
    newButton.hidden = false;
    lines = [];
  }

  function payload() {
    return {
      customer: { fullName: $('order-name').value, phone: $('order-phone').value },
      deliveryType: delivery(),
      address: $('order-address').value,
      items: lines.map((line) => ({ slug: line.slug, qty: qtyOf(line), price: priceOf(line) })),
      freight: freightValue(),
      paymentMethod: $('order-payment').value,
      saleDate: $('order-date').value
    };
  }

  function localErrors(data) {
    const errors = [];
    if (!data.customer.fullName.trim()) errors.push('fullName');
    const badLine = (i) => !(Number.isInteger(i.qty) && i.qty >= 1 && i.qty <= 99 && i.price >= 0);
    if (!data.items.length || data.items.some(badLine)) errors.push('items');
    if (!(data.freight >= 0)) errors.push('freight');
    return errors;
  }

  async function save(event) {
    event.preventDefault();
    const data = payload();
    const errors = localErrors(data);
    if (errors.length) { showErrors(errors); return; }
    showErrors([]);

    submit.disabled = true;
    submit.textContent = 'Salvando…';
    try {
      const res = await fetch('/api/orders?action=manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(data)
      });
      if (res.status === 401) { Admin.showLogin(); return; }
      if (res.status === 400) { showErrors((await res.json().catch(() => ({}))).errors || []); return; }
      if (res.status === 409) {
        const short = (await res.json().catch(() => ({}))).items || [];
        showErrors([], 'Não há garrafas suficientes: ' + short.map((i) => i.name + ' (há ' + i.available + ')').join('; ') +
          '. Corrija o estoque na aba Vinhos e salve de novo.');
        return;
      }
      if (!res.ok) throw new Error('http ' + res.status);
      const order = await res.json();
      closeForm();
      await Admin.loadOrders();
      Admin.setOrdersStatus('Pedido #' + order.id + ' salvo: ' + Admin.formatMoney(order.total) + '.', false);
    } catch (err) {
      showErrors([], 'Não foi possível salvar o pedido agora. Confira a lista antes de tentar de novo, para não lançar duas vezes.');
    } finally {
      submit.disabled = false;
      submit.textContent = 'Salvar pedido';
    }
  }

  newButton.addEventListener('click', openForm);
  $('order-cancel-form').addEventListener('click', closeForm);
  $('order-add').addEventListener('click', addLine);
  select.addEventListener('dblclick', addLine);
  search.addEventListener('input', wineOptions);
  // Enter na busca não pode salvar o pedido pela metade.
  search.addEventListener('keydown', (event) => { if (event.key === 'Enter') event.preventDefault(); });
  linesBox.addEventListener('input', (event) => {
    const row = event.target.closest('[data-line]');
    if (!row || !event.target.dataset.field) return;
    lines[Number(row.dataset.line)][event.target.dataset.field] = event.target.value;
    updateTotals();
  });
  linesBox.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (!remove) return;
    lines.splice(Number(remove.closest('[data-line]').dataset.line), 1);
    renderLines();
  });
  chargeFreight.addEventListener('change', syncVisibility);
  form.querySelectorAll('input[name="order-delivery"]').forEach((el) => el.addEventListener('change', syncVisibility));
  freightInput.addEventListener('input', updateTotals);
  form.addEventListener('submit', save);
})();
