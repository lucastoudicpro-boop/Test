import { api } from './api.js';
import { loadingHtml, esc, closeAllModals } from './ui.js';
import { renderDashboard } from './views/dashboard.js';
import { renderProducts } from './views/products.js';
import { renderMovements } from './views/movements.js';
import { renderCategories } from './views/categories.js';
import { renderSuppliers } from './views/suppliers.js';
import { renderData } from './views/data.js';

const ROUTES = {
  'tableau-de-bord': renderDashboard,
  'produits': renderProducts,
  'mouvements': renderMovements,
  'categories': renderCategories,
  'fournisseurs': renderSuppliers,
  'donnees': renderData,
};

const main = document.getElementById('main');
let navigationId = 0;

function parseHash() {
  const hash = location.hash.replace(/^#\/?/, '') || 'tableau-de-bord';
  const [route, queryString] = hash.split('?');
  return { route, params: new URLSearchParams(queryString || '') };
}

async function navigate() {
  const { route, params } = parseHash();
  const view = ROUTES[route];
  if (!view) {
    location.hash = '#/tableau-de-bord';
    return;
  }

  document.querySelectorAll('.nav a').forEach((a) => {
    a.classList.toggle('active', a.dataset.route === route);
  });

  const id = ++navigationId;
  closeAllModals();
  main.innerHTML = loadingHtml();
  // La vue construit son DOM dans un conteneur détaché : une navigation lente
  // supplantée par une plus récente ne peut pas écraser la page affichée.
  const container = document.createElement('div');
  try {
    await view(container, params);
    if (id !== navigationId) return;
    main.replaceChildren(container);
  } catch (err) {
    if (id !== navigationId) return;
    console.error(err);
    main.innerHTML = `
      <div class="card"><div class="card-body">
        <h1 style="margin-top:0;font-size:19px">Une erreur est survenue</h1>
        <p style="color:var(--text-muted)">${esc(err.message)}</p>
        <button class="btn btn-secondary" onclick="location.reload()">Recharger la page</button>
      </div></div>
    `;
  }
  main.focus({ preventScroll: true });
  refreshAlertBadge();
}

// Badge « alertes stock » dans la navigation.
async function refreshAlertBadge() {
  try {
    const data = await api('/api/products?stock=alert&per_page=1');
    const badge = document.getElementById('alert-badge');
    if (data.total > 0) {
      badge.textContent = data.total;
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  } catch { /* le badge n'est pas critique */ }
}

window.addEventListener('hashchange', navigate);
document.addEventListener('data-changed', refreshAlertBadge);
navigate();
