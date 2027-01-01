// js/admin-vinhos.js — aba Vinhos: estoque, cadastro, edição e planilha.
// Depende de window.Catalog, window.Vinhos e window.Admin (js/admin.js).
(function () {
  'use strict';

  const Admin = window.Admin;
  const Catalog = window.Catalog;
  const Vinhos = window.Vinhos;
  const $ = (id) => document.getElementById(id);
  const esc = Admin.escapeHtml;

  const status = $('stock-status');
  const listView = $('wine-list-view');
  const list = $('stock-list');
  const filter = $('stock-filter');
  const form = $('wine-form');
  const formTitle = $('wine-form-title');
  const errorsBox = $('wine-errors');
  const submit = $('wine-submit');
  const photoInput = $('wine-photo');
  const preview = $('wine-preview');
  const newButton = $('wine-new');

  const FIELD_LABELS = {
    name: 'Nome', category: 'Tipo', price: 'Preço', country: 'País', grape: 'Uva',
    abv: 'Teor alcoólico (só o número, ex.: 13,5)', description: 'Descrição (texto longo demais)',
    pairings: 'Harmonizações (no máximo 3)', image: 'Foto', quantity: 'Estoque (número inteiro, zero ou maior)'
  };
  const MAX_PHOTO_SIDE = 900;

  let stockMap = {};
  let editing = null;   // slug do vinho em edição; null = vinho novo
  let photo = '';       // foto escolhida, já reduzida (data URL)
  // Sem a lista do painel não se edita: salvar por cima da versão antiga apagaria
  // o que já foi mudado.
  let winesLoaded = false;

  function setStatus(message, isError) {
    status.hidden = !message;
    status.textContent = message || '';
    status.classList.toggle('card-msg', !!isError);
  }

  const sortedWines = (query) => (query ? Catalog.searchByName(query) : Catalog.MENU.slice())
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  // ------------------------------------------------------------------ lista --
  function rowHtml(wine) {
    const qty = typeof stockMap[wine.slug] === 'number' ? stockMap[wine.slug] : '';
    const empty = qty === 0;
    const flags = (wine.hidden ? ' <em>oculto</em>' : '') + (empty ? ' <em>esgotado</em>' : '');
    return (
      '<div class="stock-row' + (empty ? ' is-empty' : '') + (wine.hidden ? ' is-hidden' : '') + '" data-slug="' + esc(wine.slug) + '">' +
        '<img class="stock-photo" src="' + esc(wine.image) + '" alt="" loading="lazy" width="44" height="44">' +
        '<span class="stock-name">' + esc(wine.name) + flags +
          '<small>' + esc(wine.category) + ' · ' + Admin.formatMoney(wine.price) + '</small></span>' +
        '<span class="stock-actions">' +
          '<input class="stock-qty" type="number" min="0" max="9999" step="1" inputmode="numeric" value="' + esc(qty) + '" aria-label="Estoque de ' + esc(wine.name) + '">' +
          '<button class="btn btn-gold stock-save" type="button" data-stock-save>Salvar</button>' +
          '<button class="btn btn-ghost stock-save" type="button" data-wine-edit' + (winesLoaded ? '' : ' disabled') + '>Editar</button>' +
        '</span>' +
      '</div>'
    );
  }

  function render() {
    const wines = sortedWines(filter.value.trim());
    list.innerHTML = wines.length ? wines.map(rowHtml).join('') : '<p class="orders-empty">Nenhum vinho encontrado.</p>';
  }

  // ---------------------------------------------------------------- dados ----
  async function loadPanelWines() {
    try {
      const res = await fetch('/api/stock?resource=wines', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) throw new Error('http ' + res.status);
      Catalog.applyOverrides((await res.json()).wines);
      winesLoaded = true;
    } catch (err) {
      winesLoaded = false;
    }
    newButton.disabled = !winesLoaded;
  }

  async function loadStock() {
    try {
      const res = await fetch('/api/stock', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) throw new Error('http ' + res.status);
      stockMap = await res.json();
      return true;
    } catch (err) {
      return false;
    }
  }

  async function load() {
    await loadPanelWines();
    const stockOk = await loadStock();
    if (!winesLoaded) setStatus('Não foi possível carregar os vinhos cadastrados. Recarregue a página antes de editar.', true);
    else if (!stockOk) setStatus('Não foi possível carregar o estoque agora.', true);
    else setStatus('', false);
    render();
  }

  async function saveStock(row) {
    const slug = row.dataset.slug;
    const input = row.querySelector('.stock-qty');
    const quantity = Number(input.value);
    if (input.value.trim() === '' || !Number.isInteger(quantity) || quantity < 0) {
      setStatus('Informe um número inteiro, zero ou maior.', true);
      return;
    }
    const button = row.querySelector('[data-stock-save]');
    button.disabled = true;
    try {
      const res = await fetch('/api/stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ slug, quantity })
      });
      if (res.status === 401) { Admin.showLogin(); return; }
      if (!res.ok) throw new Error('http ' + res.status);
      stockMap[slug] = quantity;
      const wine = Catalog.findBySlug(slug);
      setStatus('Estoque de ' + (wine ? wine.name : slug) + ' atualizado para ' + quantity + '.', false);
      row.classList.toggle('is-empty', quantity === 0);
    } catch (err) {
      setStatus('Não foi possível salvar o estoque. Tente de novo.', true);
    } finally {
      button.disabled = false;
    }
  }

  // ------------------------------------------------------------ formulário ---
  function option(value) {
    return '<option value="' + esc(value) + '">' + esc(value) + '</option>';
  }

  function fillChoices() {
    $('wine-category').innerHTML = Vinhos.CATEGORIES.map(option).join('');
    $('wine-countries').innerHTML = Catalog.COUNTRIES.map((c) => option(c.value)).join('');
    $('wine-grapes').innerHTML = Catalog.GRAPES.map((g) => option(g.value)).join('');
    $('wine-pairings').innerHTML = Catalog.PAIRINGS.map((p) =>
      '<label><input type="checkbox" value="' + esc(p) + '"> ' + Catalog.pairingIcon(p) + ' ' + esc(p) + '</label>').join('');
  }

  const checkedPairings = () => Array.from(form.querySelectorAll('#wine-pairings input:checked')).map((el) => el.value);

  function showErrors(fields, message) {
    errorsBox.hidden = !message && !(fields && fields.length);
    if (errorsBox.hidden) { errorsBox.innerHTML = ''; return; }
    errorsBox.innerHTML = message
      ? esc(message)
      : '<strong>Confira antes de salvar:</strong><ul>' + fields.map((f) => '<li>' + esc(FIELD_LABELS[f] || f) + '</li>').join('') + '</ul>';
    errorsBox.scrollIntoView({ block: 'nearest' });
  }

  function showPreview(src) {
    preview.hidden = !src;
    if (src) preview.src = src;
    else preview.removeAttribute('src');
  }

  function openForm(slug) {
    const wine = slug ? Catalog.findBySlug(slug) : null;
    editing = wine ? wine.slug : null;
    photo = '';
    form.reset();
    fillChoices();
    showErrors([]);
    setStatus('', false);
    formTitle.textContent = wine ? 'Editando: ' + wine.name : 'Novo vinho';
    $('wine-quantity-field').hidden = !!wine;
    $('wine-photo-required').hidden = !!wine;
    if (wine) {
      $('wine-name').value = wine.name;
      $('wine-category').value = wine.category;
      $('wine-price').value = Number(wine.price).toFixed(2).replace('.', ',');
      $('wine-country').value = wine.country;
      $('wine-grape').value = wine.grape;
      $('wine-abv').value = typeof wine.abv === 'number' ? String(wine.abv).replace('.', ',') : '';
      $('wine-description').value = wine.description || '';
      $('wine-hidden').checked = !!wine.hidden;
      form.querySelectorAll('#wine-pairings input').forEach((el) => { el.checked = (wine.pairings || []).indexOf(el.value) !== -1; });
    }
    showPreview(wine ? wine.image : '');
    listView.hidden = true;
    form.hidden = false;
    form.scrollIntoView({ block: 'start' });
  }

  function closeForm() {
    form.hidden = true;
    listView.hidden = false;
    editing = null;
    photo = '';
  }

  // Reduz a foto no próprio aparelho (900 px, JPEG) antes de enviar. Sai sempre
  // quadrada, como as do catálogo: a loja preenche o espaço cortando a sobra, e
  // uma foto em pé perderia o gargalo e a base da garrafa.
  async function resizePhoto(file) {
    const bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    const side = Math.max(1, Math.min(MAX_PHOTO_SIDE, longest));
    const width = Math.round(bitmap.width * side / longest);
    const height = Math.round(bitmap.height * side / longest);
    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // sobra das laterais (e fundo transparente) em branco
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(bitmap, Math.round((side - width) / 2), Math.round((side - height) / 2), width, height);
    let quality = 0.85;
    let url = canvas.toDataURL('image/jpeg', quality);
    while (url.length > 700000 && quality > 0.4) {
      quality -= 0.15;
      url = canvas.toDataURL('image/jpeg', quality);
    }
    return url;
  }

  async function choosePhoto() {
    const file = photoInput.files && photoInput.files[0];
    const current = editing ? Catalog.findBySlug(editing).image : '';
    photo = '';
    if (!file) { showPreview(current); return; }
    submit.disabled = true;
    try {
      photo = await resizePhoto(file);
      showErrors([]);
      showPreview(photo);
    } catch (err) {
      photoInput.value = '';
      showPreview(current);
      showErrors([], 'Não consegui abrir esta foto. Use uma foto em JPG ou PNG.');
    } finally {
      submit.disabled = false;
    }
  }

  function formData() {
    const data = {
      name: $('wine-name').value,
      category: $('wine-category').value,
      price: $('wine-price').value,
      country: $('wine-country').value,
      grape: $('wine-grape').value,
      abv: $('wine-abv').value,
      description: $('wine-description').value,
      pairings: checkedPairings(),
      hidden: $('wine-hidden').checked
    };
    if (editing) data.slug = editing;
    else data.quantity = $('wine-quantity').value.trim() === '' ? -1 : Number($('wine-quantity').value);
    if (photo) data.image = photo;
    return data;
  }

  async function saveWine(event) {
    event.preventDefault();
    const data = formData();
    const errors = Vinhos.validate(data).errors;
    if (!editing && !photo) errors.push('image');
    if (!editing && !(Number.isInteger(data.quantity) && data.quantity >= 0)) errors.push('quantity');
    if (errors.length) { showErrors(errors); return; }
    showErrors([]);

    submit.disabled = true;
    submit.textContent = 'Salvando…';
    try {
      const res = await fetch('/api/stock?action=wine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(data)
      });
      if (res.status === 401) { Admin.showLogin(); return; }
      if (res.status === 409) { showErrors([], 'Já existe um vinho com este nome.'); return; }
      if (res.status === 400) { showErrors((await res.json().catch(() => ({}))).errors || []); return; }
      if (!res.ok) throw new Error('http ' + res.status);
      const saved = (await res.json()).wine;
      closeForm();
      await load();
      setStatus(saved.name + ' salvo. A loja já mostra a mudança.', false);
    } catch (err) {
      showErrors([], 'Não foi possível salvar agora. Tente de novo.');
    } finally {
      submit.disabled = false;
      submit.textContent = 'Salvar vinho';
    }
  }

  // -------------------------------------------------------------- planilha ---
  function download() {
    const blob = new Blob([Vinhos.toCsv(sortedWines(''), stockMap)], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'vinhos-vinho-e-harmonia.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  filter.addEventListener('input', render);
  list.addEventListener('click', (event) => {
    const save = event.target.closest('[data-stock-save]');
    if (save) { saveStock(save.closest('.stock-row')); return; }
    const edit = event.target.closest('[data-wine-edit]');
    if (edit) openForm(edit.closest('.stock-row').dataset.slug);
  });
  newButton.addEventListener('click', () => openForm(null));
  $('wine-cancel').addEventListener('click', closeForm);
  $('wine-export').addEventListener('click', download);
  photoInput.addEventListener('change', choosePhoto);
  form.addEventListener('submit', saveWine);
  // No máximo três harmonizações: a quarta não marca.
  $('wine-pairings').addEventListener('change', (event) => {
    if (event.target.checked && checkedPairings().length > Vinhos.MAX_PAIRINGS) event.target.checked = false;
  });

  Admin.vinhos = {
    load,
    quantityOf: (slug) => stockMap[slug]
  };
})();
