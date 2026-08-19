import { api, notifyDataChanged } from '../api.js';
import { esc, fmtInt, toast, openModal, confirmModal, emptyState } from '../ui.js';

export async function renderCategories(main) {
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Catégories</h1>
        <p class="subtitle">Organisez vos produits par famille</p>
      </div>
      <div class="header-actions">
        <button class="btn" id="btn-new">➕ Nouvelle catégorie</button>
      </div>
    </div>
    <div class="card"><div id="table-zone"></div></div>
  `;

  const tableZone = main.querySelector('#table-zone');

  async function loadTable() {
    const { items } = await api('/api/categories');
    if (items.length === 0) {
      tableZone.innerHTML = emptyState('Aucune catégorie. Créez-en une pour organiser vos produits.', '🏷️');
      return;
    }
    tableZone.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Nom</th><th class="wrap">Description</th><th class="num">Produits</th><th></th></tr></thead>
          <tbody>
            ${items.map((c) => `
              <tr data-id="${c.id}">
                <td><strong>${esc(c.name)}</strong></td>
                <td class="wrap">${esc(c.description) || '<span class="badge badge-neutral">—</span>'}</td>
                <td class="num">
                  ${c.product_count > 0
                    ? `<a class="link" href="#/produits?category_id=${c.id}">${fmtInt(c.product_count)}</a>`
                    : '0'}
                </td>
                <td>
                  <div class="row-actions">
                    <button class="btn-icon btn" data-action="edit" title="Modifier">✏️</button>
                    <button class="btn-icon btn danger" data-action="delete" title="Supprimer">🗑️</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    tableZone.querySelectorAll('tbody tr').forEach((tr) => {
      const category = items.find((c) => c.id === Number(tr.dataset.id));
      tr.querySelector('[data-action="edit"]').addEventListener('click', () => openCategoryModal(category));
      tr.querySelector('[data-action="delete"]').addEventListener('click', () => deleteCategory(category));
    });
  }

  function openCategoryModal(category = null) {
    openModal({
      title: category ? `Modifier « ${category.name} »` : 'Nouvelle catégorie',
      small: true,
      submitLabel: category ? 'Enregistrer' : 'Créer la catégorie',
      body: `
        <div class="form-grid">
          <div class="full">
            <label for="c-name">Nom</label>
            <input id="c-name" name="name" required maxlength="100" value="${esc(category?.name || '')}">
          </div>
          <div class="full">
            <label for="c-desc">Description <span class="optional">— facultatif</span></label>
            <textarea id="c-desc" name="description" maxlength="500">${esc(category?.description || '')}</textarea>
          </div>
        </div>
      `,
      onSubmit: async (form) => {
        const fd = new FormData(form);
        const body = { name: fd.get('name'), description: fd.get('description') };
        if (category) {
          await api(`/api/categories/${category.id}`, { method: 'PUT', body });
          toast('Catégorie modifiée.');
        } else {
          await api('/api/categories', { method: 'POST', body });
          toast('Catégorie créée.');
        }
        notifyDataChanged();
        loadTable();
      },
    });
  }

  async function deleteCategory(category) {
    const warning = category.product_count > 0
      ? `<br>${fmtInt(category.product_count)} produit(s) passeront en « sans catégorie ».`
      : '';
    const ok = await confirmModal({
      title: 'Supprimer la catégorie',
      message: `Supprimer <strong>${esc(category.name)}</strong> ?${warning}`,
    });
    if (!ok) return;
    try {
      await api(`/api/categories/${category.id}`, { method: 'DELETE' });
      toast('Catégorie supprimée.');
      notifyDataChanged();
      loadTable();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  main.querySelector('#btn-new').addEventListener('click', () => openCategoryModal());
  await loadTable();
}
