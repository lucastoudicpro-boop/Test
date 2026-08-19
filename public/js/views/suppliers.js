import { api, notifyDataChanged } from '../api.js';
import { esc, fmtInt, toast, openModal, confirmModal, emptyState } from '../ui.js';

export async function renderSuppliers(main) {
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Fournisseurs</h1>
        <p class="subtitle">Vos partenaires d'approvisionnement</p>
      </div>
      <div class="header-actions">
        <button class="btn" id="btn-new">➕ Nouveau fournisseur</button>
      </div>
    </div>
    <div class="card"><div id="table-zone"></div></div>
  `;

  const tableZone = main.querySelector('#table-zone');

  async function loadTable() {
    const { items } = await api('/api/suppliers');
    if (items.length === 0) {
      tableZone.innerHTML = emptyState('Aucun fournisseur enregistré pour le moment.', '🚚');
      return;
    }
    tableZone.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>Nom</th><th>Contact</th><th>E-mail</th><th>Téléphone</th>
            <th class="num">Produits</th><th></th>
          </tr></thead>
          <tbody>
            ${items.map((s) => `
              <tr data-id="${s.id}">
                <td><strong>${esc(s.name)}</strong>${s.address ? `<span class="cell-sub">${esc(s.address)}</span>` : ''}</td>
                <td>${esc(s.contact_name) || '<span class="badge badge-neutral">—</span>'}</td>
                <td>${s.email ? `<a class="link" href="mailto:${esc(s.email)}">${esc(s.email)}</a>` : '<span class="badge badge-neutral">—</span>'}</td>
                <td>${esc(s.phone) || '<span class="badge badge-neutral">—</span>'}</td>
                <td class="num">
                  ${s.product_count > 0
                    ? `<a class="link" href="#/produits?supplier_id=${s.id}">${fmtInt(s.product_count)}</a>`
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
      const supplier = items.find((s) => s.id === Number(tr.dataset.id));
      tr.querySelector('[data-action="edit"]').addEventListener('click', () => openSupplierModal(supplier));
      tr.querySelector('[data-action="delete"]').addEventListener('click', () => deleteSupplier(supplier));
    });
  }

  function openSupplierModal(supplier = null) {
    openModal({
      title: supplier ? `Modifier « ${supplier.name} »` : 'Nouveau fournisseur',
      submitLabel: supplier ? 'Enregistrer' : 'Créer le fournisseur',
      body: `
        <div class="form-grid">
          <div class="full">
            <label for="s-name">Nom de l'entreprise</label>
            <input id="s-name" name="name" required maxlength="150" value="${esc(supplier?.name || '')}">
          </div>
          <div>
            <label for="s-contact">Personne à contacter <span class="optional">— facultatif</span></label>
            <input id="s-contact" name="contact_name" maxlength="150" value="${esc(supplier?.contact_name || '')}">
          </div>
          <div>
            <label for="s-phone">Téléphone <span class="optional">— facultatif</span></label>
            <input id="s-phone" name="phone" type="tel" maxlength="50" value="${esc(supplier?.phone || '')}">
          </div>
          <div class="full">
            <label for="s-email">E-mail <span class="optional">— facultatif</span></label>
            <input id="s-email" name="email" type="email" maxlength="200" value="${esc(supplier?.email || '')}">
          </div>
          <div class="full">
            <label for="s-address">Adresse <span class="optional">— facultatif</span></label>
            <textarea id="s-address" name="address" maxlength="500">${esc(supplier?.address || '')}</textarea>
          </div>
          <div class="full">
            <label for="s-notes">Notes <span class="optional">— facultatif</span></label>
            <textarea id="s-notes" name="notes" maxlength="1000">${esc(supplier?.notes || '')}</textarea>
          </div>
        </div>
      `,
      onSubmit: async (form) => {
        const fd = new FormData(form);
        const body = {
          name: fd.get('name'),
          contact_name: fd.get('contact_name'),
          email: fd.get('email'),
          phone: fd.get('phone'),
          address: fd.get('address'),
          notes: fd.get('notes'),
        };
        if (supplier) {
          await api(`/api/suppliers/${supplier.id}`, { method: 'PUT', body });
          toast('Fournisseur modifié.');
        } else {
          await api('/api/suppliers', { method: 'POST', body });
          toast('Fournisseur créé.');
        }
        notifyDataChanged();
        loadTable();
      },
    });
  }

  async function deleteSupplier(supplier) {
    const warning = supplier.product_count > 0
      ? `<br>${fmtInt(supplier.product_count)} produit(s) passeront en « sans fournisseur ».`
      : '';
    const ok = await confirmModal({
      title: 'Supprimer le fournisseur',
      message: `Supprimer <strong>${esc(supplier.name)}</strong> ?${warning}`,
    });
    if (!ok) return;
    try {
      await api(`/api/suppliers/${supplier.id}`, { method: 'DELETE' });
      toast('Fournisseur supprimé.');
      notifyDataChanged();
      loadTable();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  main.querySelector('#btn-new').addEventListener('click', () => openSupplierModal());
  await loadTable();
}
