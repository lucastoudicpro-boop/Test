import { api } from '../api.js';
import { esc, fmtMoney, fmtInt, fmtDateTime, fmtDay, stockBadge, typeBadge, deltaHtml, emptyState } from '../ui.js';

function chartSvg(days) {
  const width = 940;
  const height = 240;
  const pad = { top: 14, right: 14, bottom: 30, left: 44 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(4, ...days.map((d) => Math.max(d.in_units, d.out_units)));
  const groupW = innerW / days.length;
  const barW = Math.max(3, groupW / 2 - 2);

  let bars = '';
  let labels = '';
  days.forEach((d, i) => {
    const x = pad.left + i * groupW;
    const hIn = (d.in_units / max) * innerH;
    const hOut = (d.out_units / max) * innerH;
    const title = `${fmtDay(d.day)} — Entrées : ${d.in_units}, Sorties : ${d.out_units}`;
    bars += `<g><title>${esc(title)}</title>
      <rect x="${(x + groupW / 2 - barW - 1).toFixed(1)}" y="${(pad.top + innerH - hIn).toFixed(1)}"
            width="${barW.toFixed(1)}" height="${hIn.toFixed(1)}" rx="1.5" fill="#16a34a"></rect>
      <rect x="${(x + groupW / 2 + 1).toFixed(1)}" y="${(pad.top + innerH - hOut).toFixed(1)}"
            width="${barW.toFixed(1)}" height="${hOut.toFixed(1)}" rx="1.5" fill="#dc2626"></rect>
      <rect x="${x.toFixed(1)}" y="${pad.top}" width="${groupW.toFixed(1)}" height="${innerH}" fill="transparent"></rect>
    </g>`;
    if (i % 5 === 0 || i === days.length - 1) {
      labels += `<text x="${(x + groupW / 2).toFixed(1)}" y="${height - 9}" text-anchor="middle"
        font-size="11" fill="#64748b">${esc(fmtDay(d.day))}</text>`;
    }
  });

  let grid = '';
  const steps = 4;
  for (let s = 0; s <= steps; s++) {
    const y = pad.top + innerH - (s / steps) * innerH;
    const value = Math.round((s / steps) * max);
    grid += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"
      stroke="#e2e8f0" stroke-width="1"></line>
      <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${fmtInt(value)}</text>`;
  }

  return `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img"
    aria-label="Mouvements de stock des 30 derniers jours">${grid}${bars}${labels}</svg>`;
}

export async function renderDashboard(main) {
  const data = await api('/api/dashboard');
  const { totals } = data;

  const lowStockRows = data.low_stock.map((p) => `
    <li>
      <div class="grow">
        <span class="title">${esc(p.name)}</span>
        <span class="sub">${esc(p.sku)}${p.category_name ? ' · ' + esc(p.category_name) : ''}</span>
      </div>
      <span class="sub">${fmtInt(p.quantity)} / seuil ${fmtInt(p.min_quantity)}</span>
      ${stockBadge(p.stock_status)}
    </li>
  `).join('');

  const recentRows = data.recent_movements.map((m) => `
    <li>
      <div class="grow">
        <span class="title">${esc(m.product_name)}</span>
        <span class="sub">${esc(fmtDateTime(m.created_at))}${m.reason ? ' · ' + esc(m.reason) : ''}</span>
      </div>
      ${deltaHtml(m.delta)}
      ${typeBadge(m.type)}
    </li>
  `).join('');

  const topValueRows = data.top_value.map((p) => `
    <li>
      <div class="grow">
        <span class="title">${esc(p.name)}</span>
        <span class="sub">${esc(p.sku)} · ${fmtInt(p.quantity)} unités</span>
      </div>
      <strong>${fmtMoney(p.stock_value)}</strong>
    </li>
  `).join('');

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Tableau de bord</h1>
        <p class="subtitle">Vue d'ensemble de votre stock</p>
      </div>
      <div class="header-actions">
        <a class="btn" href="#/mouvements">➕ Nouveau mouvement</a>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Produits</div>
        <div class="kpi-value">${fmtInt(totals.product_count)}</div>
        <div class="kpi-sub">${fmtInt(totals.stock_units)} unités en stock</div>
      </div>
      <div class="kpi kpi-primary">
        <div class="kpi-label">Valeur du stock</div>
        <div class="kpi-value">${fmtMoney(totals.stock_value_purchase)}</div>
        <div class="kpi-sub">${fmtMoney(totals.stock_value_sale)} en prix de vente</div>
      </div>
      <div class="kpi ${totals.low_count > 0 ? 'kpi-warn' : ''}">
        <div class="kpi-label">Stock bas</div>
        <div class="kpi-value">${fmtInt(totals.low_count)}</div>
        <div class="kpi-sub">sous le seuil d'alerte</div>
      </div>
      <div class="kpi ${totals.out_count > 0 ? 'kpi-danger' : ''}">
        <div class="kpi-label">Ruptures</div>
        <div class="kpi-value">${fmtInt(totals.out_count)}</div>
        <div class="kpi-sub">produits épuisés</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Mouvements (7 j)</div>
        <div class="kpi-value">${fmtInt(totals.movements_7d)}</div>
        <div class="kpi-sub">${fmtInt(totals.category_count)} catégories · ${fmtInt(totals.supplier_count)} fournisseurs</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">Mouvements des 30 derniers jours</div>
      <div class="card-body">${chartSvg(data.chart)}</div>
      <div class="chart-legend">
        <span><span class="dot" style="background:#16a34a"></span>Entrées</span>
        <span><span class="dot" style="background:#dc2626"></span>Sorties</span>
      </div>
    </div>

    <div class="two-col">
      <div class="card">
        <div class="card-header">
          ⚠️ Produits en alerte
          <a class="link" href="#/produits?stock=alert">Voir tout</a>
        </div>
        <div class="card-body tight">
          ${data.low_stock.length ? `<ul class="mini-list">${lowStockRows}</ul>` : emptyState('Aucune alerte : tous les stocks sont au-dessus de leur seuil.', '✅')}
        </div>
      </div>
      <div class="card">
        <div class="card-header">
          🔄 Derniers mouvements
          <a class="link" href="#/mouvements">Voir tout</a>
        </div>
        <div class="card-body tight">
          ${data.recent_movements.length ? `<ul class="mini-list">${recentRows}</ul>` : emptyState('Aucun mouvement pour le moment.')}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">💰 Plus fortes valeurs de stock</div>
      <div class="card-body tight">
        ${data.top_value.length ? `<ul class="mini-list">${topValueRows}</ul>` : emptyState('Aucun produit en stock.')}
      </div>
    </div>
  `;
}
