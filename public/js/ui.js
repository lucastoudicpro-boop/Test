// ————— Échappement & formats —————
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

const moneyFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const intFmt = new Intl.NumberFormat('fr-FR');

export const fmtMoney = (n) => moneyFmt.format(Number(n) || 0);
export const fmtInt = (n) => intFmt.format(Number(n) || 0);

export function fmtDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

export function fmtDay(isoDay) {
  const d = new Date(`${isoDay}T12:00:00Z`);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

export function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

// ————— Badges —————
export function stockBadge(status) {
  if (status === 'out') return '<span class="badge badge-out">Rupture</span>';
  if (status === 'low') return '<span class="badge badge-low">Stock bas</span>';
  return '<span class="badge badge-ok">OK</span>';
}

export function typeBadge(type) {
  if (type === 'IN') return '<span class="badge badge-in">Entrée</span>';
  if (type === 'OUT') return '<span class="badge badge-out">Sortie</span>';
  return '<span class="badge badge-adjust">Ajustement</span>';
}

export function deltaHtml(delta) {
  if (delta > 0) return `<span class="delta-pos">+${fmtInt(delta)}</span>`;
  return `<span class="delta-neg">−${fmtInt(-delta)}</span>`;
}

// ————— Toasts —————
export function toast(message, type = 'success') {
  const root = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = `${type === 'error' ? '⚠️' : '✓'} ${message}`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.3s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, type === 'error' ? 6000 : 3500);
}

// ————— Modales —————
const openModalClosers = new Set();

// Ferme toute modale restée ouverte (appelé à chaque navigation).
export function closeAllModals() {
  for (const close of [...openModalClosers]) close();
}

// openModal({ title, body, submitLabel, danger, small, onSubmit })
// onSubmit(form, close) — retourner false pour laisser la modale ouverte.
export function openModal({ title, body, submitLabel = 'Enregistrer', danger = false, small = false, onSubmit }) {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <form class="modal ${small ? 'modal-sm' : ''}" novalidate>
      <div class="modal-header">
        <h2>${esc(title)}</h2>
        <button type="button" class="modal-close" aria-label="Fermer">✕</button>
      </div>
      <div class="modal-body">${body}</div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-cancel>Annuler</button>
        <button type="submit" class="btn ${danger ? 'btn-danger' : ''}">${esc(submitLabel)}</button>
      </div>
    </form>
  `;
  const form = overlay.querySelector('form');

  const close = () => {
    openModalClosers.delete(close);
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  openModalClosers.add(close);
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector('.modal-close').addEventListener('click', close);
  overlay.querySelector('[data-cancel]').addEventListener('click', close);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    try {
      const result = await onSubmit(form, close);
      if (result !== false) close();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });

  root.appendChild(overlay);
  const first = form.querySelector('input:not([disabled]):not([type="hidden"]), select, textarea');
  if (first) first.focus();
  return { form, close };
}

export function confirmModal({ title, message, confirmLabel = 'Supprimer' }) {
  return new Promise((resolve) => {
    const { form } = openModal({
      title,
      body: `<p style="margin:0">${message}</p>`,
      submitLabel: confirmLabel,
      danger: true,
      small: true,
      onSubmit: (f, close) => {
        resolve(true);
        close();
        return false;
      },
    });
    // Résout false si la modale se ferme sans confirmation (resolve est idempotent).
    const observer = new MutationObserver(() => {
      if (!document.body.contains(form)) {
        observer.disconnect();
        resolve(false);
      }
    });
    observer.observe(document.getElementById('modal-root'), { childList: true });
  });
}

// ————— Divers —————
export function loadingHtml() {
  return '<div class="loading"><div class="spinner" role="status" aria-label="Chargement"></div></div>';
}

export function emptyState(message, icon = '📭') {
  return `<div class="empty-state"><div class="empty-icon">${icon}</div>${esc(message)}</div>`;
}

export function paginationHtml({ page, pages, total, labelSingular, labelPlural }) {
  const label = total > 1 ? labelPlural : labelSingular;
  return `
    <div class="pagination">
      <span>${fmtInt(total)} ${esc(label)}</span>
      <span class="pages">
        <button class="btn btn-secondary btn-sm" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Précédent</button>
        <span>Page ${page} / ${pages}</span>
        <button class="btn btn-secondary btn-sm" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Suivant →</button>
      </span>
    </div>
  `;
}

export function bindPagination(container, onPage) {
  container.querySelectorAll('[data-page]').forEach((btn) => {
    btn.addEventListener('click', () => onPage(Number(btn.dataset.page)));
  });
}

export function optionList(items, selectedId, emptyLabel) {
  let html = `<option value="">${esc(emptyLabel)}</option>`;
  for (const item of items) {
    const selected = Number(selectedId) === item.id ? 'selected' : '';
    html += `<option value="${item.id}" ${selected}>${esc(item.name)}</option>`;
  }
  return html;
}
