import { api, notifyDataChanged } from '../api.js';
import {
  esc, fmtMoney, fmtInt, stockBadge, toast, openModal, confirmModal,
  loadingHtml, emptyState, paginationHtml, bindPagination, debounce, optionList,
} from '../ui.js';

const SORTABLE = [
  { key: 'sku', label: 'SKU' },
  { key: 'name', label: 'Produit' },
  { key: 'category', label: 'Catégorie' },
  { key: 'supplier', label: 'Fournisseur' },
  { key: 'purchase_price', label: "Prix d'achat", num: true },
  { key: 'sale_price', label: 'Prix de vente', num: true },
  { key: 'quantity', label: 'Stock', num: true },
];

export async function renderProducts(main, params) {
  const state = {
    q: params.get('q') || '',
    category_id: params.get('category_id') || '',
    supplier_id: params.get('supplier_id') || '',
    stock: params.get('stock') || '',
    sort: 'name',
    dir: 'asc',
    page: 1,
  };

  const [categories, suppliers] = await Promise.all([
    api('/api/categories').then((d) => d.items),
    api('/api/suppliers').then((d) => d.items),
  ]);

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Produits</h1>
        <p class="subtitle">Catalogue et niveaux de stock</p>
      </div>
      <div class="header-actions">
        <a class="btn btn-secondary" href="/api/export/products.csv" download>⬇️ Exporter CSV</a>
        <button class="btn" id="btn-new">➕ Nouveau produit</button>
      </div>
    </div>
    <div class="card">
      <div class="toolbar">
        <input type="search" id="f-q" placeholder="Rechercher (nom, SKU, emplacement…)"
               value="${esc(state.q)}" aria-label="Rechercher un produit">
        <select id="f-category" aria-label="Filtrer par catégorie">
          ${optionList(categories, state.category_id, 'Toutes les catégories')}
        </select>
        <select id="f-supplier" aria-label="Filtrer par fournisseur">
          ${optionList(suppliers, state.supplier_id, 'Tous les fournisseurs')}
        </select>
        <select id="f-stock" aria-label="Filtrer par état du stock">
          <option value="">Tous les états</option>
          <option value="ok" ${state.stock === 'ok' ? 'selected' : ''}>Stock OK</option>
          <option value="low" ${state.stock === 'low' ? 'selected' : ''}>Stock bas</option>
          <option value="out" ${state.stock === 'out' ? 'selected' : ''}>Rupture</option>
          <option value="alert" ${state.stock === 'alert' ? 'selected' : ''}>Alertes (bas + rupture)</option>
        </select>
      </div>
      <div id="table-zone"></div>
    </div>
  `;

  const tableZone = main.querySelector('#table-zone');

  async function loadTable() {
    tableZone.innerHTML = loadingHtml();
    const qs = new URLSearchParams();
    if (state.q) qs.set('q', state.q);
    if (state.category_id) qs.set('category_id', state.category_id);
    if (state.supplier_id) qs.set('supplier_id', state.supplier_id);
    if (state.stock) qs.set('stock', state.stock);
    qs.set('sort', state.sort);
    qs.set('dir', state.dir);
    qs.set('page', state.page);
    let data;
    try {
      data = await api(`/api/products?${qs}`);
    } catch (err) {
      tableZone.innerHTML = emptyState(err.message, '⚠️');
      return;
    }

    // Page devenue vide (ex. dernière suppression de la page) : reculer
    // vers la dernière page réelle plutôt qu'afficher un faux « aucun produit ».
    if (data.items.length === 0 && data.total > 0 && state.page > data.pages) {
      state.page = data.pages;
      return loadTable();
    }

    if (data.items.length === 0) {
      tableZone.innerHTML = emptyState(
        state.q || state.category_id || state.supplier_id || state.stock
          ? 'Aucun produit ne correspond à ces critères.'
          : 'Aucun produit pour le moment. Créez votre premier produit !',
        '🗃️');
      return;
    }

    const headers = SORTABLE.map((h) => {
      const active = state.sort === h.key;
      const arrow = active ? (state.dir === 'asc' ? '▲' : '▼') : '';
      return `<th class="sortable ${h.num ? 'num' : ''}" data-sort="${h.key}"
        aria-sort="${active ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none'}">
        ${esc(h.label)} <span class="sort-arrow">${arrow}</span></th>`;
    }).join('');

    const rows = data.items.map((p) => `
      <tr data-id="${p.id}">
        <td><code>${esc(p.sku)}</code></td>
        <td class="wrap">
          <strong>${esc(p.name)}</strong>
          ${p.location ? `<span class="cell-sub">📍 ${esc(p.location)}</span>` : ''}
        </td>
        <td>${p.category_name ? esc(p.category_name) : '<span class="badge badge-neutral">—</span>'}</td>
        <td>${p.supplier_name ? esc(p.supplier_name) : '<span class="badge badge-neutral">—</span>'}</td>
        <td class="num">${fmtMoney(p.purchase_price)}</td>
        <td class="num">${fmtMoney(p.sale_price)}</td>
        <td class="num"><strong>${fmtInt(p.quantity)}</strong>${p.min_quantity > 0 ? `<span class="cell-sub">seuil ${fmtInt(p.min_quantity)}</span>` : ''}</td>
        <td>${stockBadge(p.stock_status)}</td>
        <td>
          <div class="row-actions">
            <button class="btn-icon btn" data-action="in" title="Entrée de stock">➕</button>
            <button class="btn-icon btn" data-action="out" title="Sortie de stock" ${p.quantity === 0 ? 'disabled' : ''}>➖</button>
            <a class="btn-icon btn" href="#/mouvements?product_id=${p.id}" title="Historique des mouvements">🕒</a>
            <button class="btn-icon btn" data-action="edit" title="Modifier">✏️</button>
            <button class="btn-icon btn danger" data-action="delete" title="Supprimer">🗑️</button>
          </div>
        </td>
      </tr>
    `).join('');

    tableZone.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr>${headers}<th></th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${paginationHtml({ ...data, labelSingular: 'produit', labelPlural: 'produits' })}
    `;

    tableZone.querySelectorAll('th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (state.sort === key) {
          state.dir = state.dir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sort = key;
          state.dir = 'asc';
        }
        state.page = 1;
        loadTable();
      });
    });

    bindPagination(tableZone, (page) => {
      state.page = page;
      loadTable();
    });

    tableZone.querySelectorAll('tbody tr').forEach((tr) => {
      const id = Number(tr.dataset.id);
      const product = data.items.find((p) => p.id === id);
      tr.querySelectorAll('[data-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const action = btn.dataset.action;
          if (action === 'in') openMovementModal(product, 'IN');
          else if (action === 'out') openMovementModal(product, 'OUT');
          else if (action === 'edit') openProductModal(product);
          else if (action === 'delete') deleteProduct(product);
        });
      });
    });
  }

  function productFormHtml(p = {}) {
    return `
      <div class="form-grid">
        <div class="full">
          <label for="p-name">Nom du produit</label>
          <input id="p-name" name="name" required maxlength="200" value="${esc(p.name || '')}">
        </div>
        <div>
          <label for="p-sku">Référence (SKU) <span class="optional">— auto si vide</span></label>
          <input id="p-sku" name="sku" maxlength="60" value="${esc(p.sku || '')}" placeholder="ex. PRD-000123">
        </div>
        <div>
          <label for="p-location">Emplacement <span class="optional">— facultatif</span></label>
          <input id="p-location" name="location" maxlength="100" value="${esc(p.location || '')}" placeholder="ex. Allée B, étagère 3">
        </div>
        <div>
          <label for="p-category">Catégorie</label>
          <select id="p-category" name="category_id">${optionList(categories, p.category_id, 'Sans catégorie')}</select>
        </div>
        <div>
          <label for="p-supplier">Fournisseur</label>
          <select id="p-supplier" name="supplier_id">${optionList(suppliers, p.supplier_id, 'Sans fournisseur')}</select>
        </div>
        <div>
          <label for="p-purchase">Prix d'achat (€)</label>
          <input id="p-purchase" name="purchase_price" type="number" step="0.01" min="0" value="${p.purchase_price ?? ''}" placeholder="0,00">
        </div>
        <div>
          <label for="p-sale">Prix de vente (€)</label>
          <input id="p-sale" name="sale_price" type="number" step="0.01" min="0" value="${p.sale_price ?? ''}" placeholder="0,00">
        </div>
        <div>
          ${p.id ? `
            <label for="p-qty">Stock actuel</label>
            <input id="p-qty" type="number" value="${p.quantity}" disabled>
            <div class="field-hint">Le stock se modifie via les mouvements (entrée, sortie, ajustement).</div>
          ` : `
            <label for="p-qty">Stock initial</label>
            <input id="p-qty" name="quantity" type="number" min="0" step="1" value="0">
          `}
        </div>
        <div>
          <label for="p-min">Seuil d'alerte <span class="optional">— 0 pour désactiver</span></label>
          <input id="p-min" name="min_quantity" type="number" min="0" step="1" value="${p.min_quantity ?? 0}">
        </div>
        <div class="full">
          <label for="p-desc">Description <span class="optional">— facultatif</span></label>
          <textarea id="p-desc" name="description" maxlength="2000">${esc(p.description || '')}</textarea>
        </div>
      </div>
    `;
  }

  function readProductForm(form) {
    const fd = new FormData(form);
    const body = {
      name: fd.get('name'),
      sku: fd.get('sku'),
      location: fd.get('location'),
      category_id: fd.get('category_id') || null,
      supplier_id: fd.get('supplier_id') || null,
      purchase_price: fd.get('purchase_price') === '' ? 0 : Number(fd.get('purchase_price')),
      sale_price: fd.get('sale_price') === '' ? 0 : Number(fd.get('sale_price')),
      min_quantity: fd.get('min_quantity') === '' ? 0 : Number(fd.get('min_quantity')),
      description: fd.get('description'),
    };
    if (fd.has('quantity')) {
      body.quantity = fd.get('quantity') === '' ? 0 : Number(fd.get('quantity'));
    }
    return body;
  }

  function openProductModal(product = null) {
    openModal({
      title: product ? `Modifier « ${product.name} »` : 'Nouveau produit',
      body: productFormHtml(product || {}),
      submitLabel: product ? 'Enregistrer' : 'Créer le produit',
      onSubmit: async (form) => {
        const body = readProductForm(form);
        if (product) {
          await api(`/api/products/${product.id}`, { method: 'PUT', body });
          toast('Produit modifié.');
        } else {
          await api('/api/products', { method: 'POST', body });
          toast('Produit créé.');
        }
        notifyDataChanged();
        loadTable();
      },
    });
  }

  function openMovementModal(product, type) {
    const isIn = type === 'IN';
    const reasons = isIn
      ? ['Achat fournisseur', 'Retour client', 'Production', 'Autre']
      : ['Vente', 'Casse', 'Perte', 'Vol', 'Usage interne', 'Autre'];
    openModal({
      title: `${isIn ? 'Entrée' : 'Sortie'} de stock — ${product.name}`,
      small: true,
      submitLabel: isIn ? "Enregistrer l'entrée" : 'Enregistrer la sortie',
      body: `
        <p style="margin:0 0 14px;color:var(--text-muted)">
          Stock actuel : <strong>${fmtInt(product.quantity)}</strong>
        </p>
        <div class="form-grid">
          <div class="full">
            <label for="m-qty">Quantité</label>
            <input id="m-qty" name="quantity" type="number" min="1" step="1" required
                   ${!isIn ? `max="${product.quantity}"` : ''} value="1">
          </div>
          <div class="full">
            <label for="m-reason">Motif</label>
            <input id="m-reason" name="reason" list="reason-list" maxlength="200"
                   placeholder="${esc(reasons[0])}">
            <datalist id="reason-list">
              ${reasons.map((r) => `<option value="${esc(r)}"></option>`).join('')}
            </datalist>
          </div>
          <div class="full">
            <label for="m-note">Note <span class="optional">— facultatif</span></label>
            <input id="m-note" name="note" maxlength="1000">
          </div>
        </div>
      `,
      onSubmit: async (form) => {
        const fd = new FormData(form);
        await api('/api/movements', {
          method: 'POST',
          body: {
            product_id: product.id,
            type,
            quantity: Number(fd.get('quantity')),
            reason: fd.get('reason'),
            note: fd.get('note'),
          },
        });
        toast(isIn ? 'Entrée de stock enregistrée.' : 'Sortie de stock enregistrée.');
        notifyDataChanged();
        loadTable();
      },
    });
  }

  async function deleteProduct(product) {
    const ok = await confirmModal({
      title: 'Supprimer le produit',
      message: `Supprimer <strong>${esc(product.name)}</strong> (${esc(product.sku)}) ?<br>
        Son historique de mouvements sera également supprimé. Cette action est irréversible.`,
    });
    if (!ok) return;
    try {
      await api(`/api/products/${product.id}`, { method: 'DELETE' });
      toast('Produit supprimé.');
      notifyDataChanged();
      loadTable();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  main.querySelector('#btn-new').addEventListener('click', () => openProductModal());
  main.querySelector('#f-q').addEventListener('input', debounce((e) => {
    state.q = e.target.value.trim();
    state.page = 1;
    loadTable();
  }));
  for (const [selId, key] of [['#f-category', 'category_id'], ['#f-supplier', 'supplier_id'], ['#f-stock', 'stock']]) {
    main.querySelector(selId).addEventListener('change', (e) => {
      state[key] = e.target.value;
      state.page = 1;
      loadTable();
    });
  }

  await loadTable();
}
