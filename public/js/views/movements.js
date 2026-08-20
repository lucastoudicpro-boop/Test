import { api, notifyDataChanged } from '../api.js';
import {
  esc, fmtInt, fmtDateTime, typeBadge, deltaHtml, toast,
  loadingHtml, emptyState, paginationHtml, bindPagination, debounce,
} from '../ui.js';

const REASONS = {
  IN: ['Achat fournisseur', 'Retour client', 'Production', 'Autre'],
  OUT: ['Vente', 'Casse', 'Perte', 'Vol', 'Usage interne', 'Autre'],
  ADJUST: ['Inventaire', 'Correction', 'Autre'],
};

export async function renderMovements(main, params) {
  const state = {
    product_id: params.get('product_id') || '',
    type: '',
    q: '',
    from: '',
    to: '',
    page: 1,
  };

  const products = await fetchAllProducts();

  async function fetchAllProducts() {
    // Récupère tous les produits (par pages de 100) pour les listes déroulantes.
    const all = [];
    let page = 1;
    for (;;) {
      const data = await api(`/api/products?per_page=100&sort=name&page=${page}`);
      all.push(...data.items);
      if (page >= data.pages) break;
      page++;
    }
    return all;
  }

  const productOptions = (selectedId) => products.map((p) =>
    `<option value="${p.id}" ${Number(selectedId) === p.id ? 'selected' : ''}>
      ${esc(p.name)} (${esc(p.sku)}) — stock : ${fmtInt(p.quantity)}
    </option>`).join('');

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Mouvements de stock</h1>
        <p class="subtitle">Entrées, sorties et ajustements d'inventaire</p>
      </div>
      <div class="header-actions">
        <a class="btn btn-secondary" href="/api/export/movements.csv" download>⬇️ Exporter CSV</a>
      </div>
    </div>

    <div class="card">
      <div class="card-header">Nouveau mouvement</div>
      <div class="card-body">
        ${products.length === 0 ? `
          <p style="margin:0;color:var(--text-muted)">
            Créez d'abord un produit dans <a class="link" href="#/produits">Produits</a> pour enregistrer un mouvement.
          </p>
        ` : `
        <form id="movement-form" novalidate>
          <div class="form-grid">
            <div class="full">
              <label>Type de mouvement</label>
              <div class="radio-group">
                <label class="radio-pill"><input type="radio" name="type" value="IN" checked> ⬆️ Entrée</label>
                <label class="radio-pill"><input type="radio" name="type" value="OUT"> ⬇️ Sortie</label>
                <label class="radio-pill"><input type="radio" name="type" value="ADJUST"> 🔧 Ajustement (comptage)</label>
              </div>
            </div>
            <div class="full">
              <label for="mv-filter">Produit</label>
              <input id="mv-filter" type="search" placeholder="Filtrer la liste des produits…"
                     aria-label="Filtrer la liste des produits" style="margin-bottom:8px">
              <select id="mv-product" name="product_id" required size="1">
                ${productOptions(state.product_id)}
              </select>
            </div>
            <div>
              <label for="mv-qty" id="mv-qty-label">Quantité</label>
              <input id="mv-qty" name="quantity" type="number" min="1" step="1" required value="1">
              <div class="field-hint" id="mv-qty-hint"></div>
            </div>
            <div>
              <label for="mv-reason">Motif</label>
              <input id="mv-reason" name="reason" list="mv-reasons" maxlength="200">
              <datalist id="mv-reasons"></datalist>
            </div>
            <div class="full">
              <label for="mv-note">Note <span class="optional">— facultatif</span></label>
              <input id="mv-note" name="note" maxlength="1000">
            </div>
            <div class="full">
              <button type="submit" class="btn">Enregistrer le mouvement</button>
            </div>
          </div>
        </form>
        `}
      </div>
    </div>

    <div class="card">
      <div class="card-header">Historique</div>
      <div class="toolbar">
        <input type="search" id="h-q" placeholder="Rechercher (produit, motif…)" aria-label="Rechercher dans l'historique">
        <select id="h-product" aria-label="Filtrer par produit">
          <option value="">Tous les produits</option>
          ${productOptions(state.product_id)}
        </select>
        <select id="h-type" aria-label="Filtrer par type">
          <option value="">Tous les types</option>
          <option value="IN">Entrées</option>
          <option value="OUT">Sorties</option>
          <option value="ADJUST">Ajustements</option>
        </select>
        <label style="display:flex;align-items:center;gap:6px;margin:0;font-weight:500">
          Du <input type="date" id="h-from" style="width:auto">
        </label>
        <label style="display:flex;align-items:center;gap:6px;margin:0;font-weight:500">
          au <input type="date" id="h-to" style="width:auto">
        </label>
      </div>
      <div id="history-zone"></div>
    </div>
  `;

  // — Formulaire de saisie —
  const form = main.querySelector('#movement-form');
  if (form) {
    const productSelect = form.querySelector('#mv-product');
    const filterInput = form.querySelector('#mv-filter');
    const qtyLabel = form.querySelector('#mv-qty-label');
    const qtyInput = form.querySelector('#mv-qty');
    const qtyHint = form.querySelector('#mv-qty-hint');
    const reasonInput = form.querySelector('#mv-reason');
    const reasonList = form.querySelector('#mv-reasons');

    function currentType() {
      return form.querySelector('input[name="type"]:checked').value;
    }

    function refreshTypeUi() {
      const type = currentType();
      const product = products.find((p) => p.id === Number(productSelect.value));
      if (type === 'ADJUST') {
        qtyLabel.textContent = 'Nouveau stock (comptage)';
        qtyInput.min = 0;
        qtyInput.removeAttribute('max');
        if (product) qtyInput.value = product.quantity;
        qtyHint.textContent = product ? `Stock actuel : ${fmtInt(product.quantity)}` : '';
      } else {
        qtyLabel.textContent = 'Quantité';
        qtyInput.min = 1;
        if (Number(qtyInput.value) < 1) qtyInput.value = 1;
        if (type === 'OUT' && product) {
          qtyInput.max = product.quantity;
          qtyHint.textContent = `Disponible : ${fmtInt(product.quantity)}`;
        } else {
          qtyInput.removeAttribute('max');
          qtyHint.textContent = product ? `Stock actuel : ${fmtInt(product.quantity)}` : '';
        }
      }
      reasonList.innerHTML = REASONS[type].map((r) => `<option value="${esc(r)}"></option>`).join('');
      reasonInput.placeholder = REASONS[type][0];
    }

    // Reconstruit les deux listes déroulantes (formulaire + filtre historique)
    // avec les stocks à jour, en préservant filtre et sélection.
    function rebuildProductSelects() {
      const filter = filterInput.value.trim().toLowerCase();
      const filtered = filter === ''
        ? products
        : products.filter((p) =>
          p.name.toLowerCase().includes(filter) || p.sku.toLowerCase().includes(filter));
      const selected = productSelect.value;
      productSelect.innerHTML = filtered.map((p) =>
        `<option value="${p.id}">${esc(p.name)} (${esc(p.sku)}) — stock : ${fmtInt(p.quantity)}</option>`).join('');
      if (filtered.some((p) => String(p.id) === selected)) productSelect.value = selected;
      const historySelect = main.querySelector('#h-product');
      const historySelected = historySelect.value;
      historySelect.innerHTML = `<option value="">Tous les produits</option>${productOptions(historySelected)}`;
      historySelect.value = historySelected;
    }

    form.querySelectorAll('input[name="type"]').forEach((radio) => {
      radio.addEventListener('change', refreshTypeUi);
    });
    productSelect.addEventListener('change', refreshTypeUi);
    filterInput.addEventListener('input', () => {
      rebuildProductSelects();
      refreshTypeUi();
    });
    refreshTypeUi();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      if (!productSelect.value) {
        toast('Sélectionnez un produit.', 'error');
        return;
      }
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        await api('/api/movements', {
          method: 'POST',
          body: {
            product_id: Number(productSelect.value),
            type: currentType(),
            quantity: Number(qtyInput.value),
            reason: reasonInput.value,
            note: form.querySelector('#mv-note').value,
          },
        });
        toast('Mouvement enregistré.');
        form.querySelector('#mv-note').value = '';
        reasonInput.value = '';
        // Met à jour le stock affiché dans les listes déroulantes.
        const updated = await api(`/api/products/${productSelect.value}`);
        const local = products.find((p) => p.id === updated.id);
        if (local) local.quantity = updated.quantity;
        rebuildProductSelects();
        refreshTypeUi();
        notifyDataChanged();
        state.page = 1;
        loadHistory();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  // — Historique —
  const historyZone = main.querySelector('#history-zone');

  async function loadHistory() {
    historyZone.innerHTML = loadingHtml();
    const qs = new URLSearchParams();
    if (state.product_id) qs.set('product_id', state.product_id);
    if (state.type) qs.set('type', state.type);
    if (state.q) qs.set('q', state.q);
    if (state.from) qs.set('from', state.from);
    if (state.to) qs.set('to', state.to);
    qs.set('page', state.page);
    let data;
    try {
      data = await api(`/api/movements?${qs}`);
    } catch (err) {
      historyZone.innerHTML = emptyState(err.message, '⚠️');
      return;
    }

    if (data.items.length === 0 && data.total > 0 && state.page > data.pages) {
      state.page = data.pages;
      return loadHistory();
    }

    if (data.items.length === 0) {
      historyZone.innerHTML = emptyState('Aucun mouvement trouvé.', '🔄');
      return;
    }

    const rows = data.items.map((m) => `
      <tr>
        <td>${esc(fmtDateTime(m.created_at))}</td>
        <td class="wrap"><strong>${esc(m.product_name)}</strong><span class="cell-sub">${esc(m.product_sku)}</span></td>
        <td>${typeBadge(m.type)}</td>
        <td class="num">${deltaHtml(m.delta)}</td>
        <td class="num">${fmtInt(m.stock_after)}</td>
        <td class="wrap">${esc(m.reason) || '<span class="badge badge-neutral">—</span>'}</td>
        <td class="wrap">${esc(m.note)}</td>
      </tr>
    `).join('');

    historyZone.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>Date</th><th>Produit</th><th>Type</th>
            <th class="num">Variation</th><th class="num">Stock après</th>
            <th>Motif</th><th>Note</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${paginationHtml({ ...data, labelSingular: 'mouvement', labelPlural: 'mouvements' })}
    `;
    bindPagination(historyZone, (page) => {
      state.page = page;
      loadHistory();
    });
  }

  main.querySelector('#h-q').addEventListener('input', debounce((e) => {
    state.q = e.target.value.trim();
    state.page = 1;
    loadHistory();
  }));
  main.querySelector('#h-product').addEventListener('change', (e) => {
    state.product_id = e.target.value;
    state.page = 1;
    loadHistory();
  });
  main.querySelector('#h-type').addEventListener('change', (e) => {
    state.type = e.target.value;
    state.page = 1;
    loadHistory();
  });
  main.querySelector('#h-from').addEventListener('change', (e) => {
    state.from = e.target.value;
    state.page = 1;
    loadHistory();
  });
  main.querySelector('#h-to').addEventListener('change', (e) => {
    state.to = e.target.value;
    state.page = 1;
    loadHistory();
  });

  await loadHistory();
}
