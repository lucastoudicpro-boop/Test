import { HttpError, sendJson, readJsonBody } from '../http.js';
import { vStr, vInt, vRouteId, vPagination } from '../validate.js';
import { transaction, nowIso } from '../db.js';

const TYPES = ['IN', 'OUT', 'ADJUST'];

export const MAX_QUANTITY = 99999999;

// Applique un mouvement de stock de façon atomique. Utilisé par l'API et
// par l'import CSV. À appeler DANS une transaction (ou en crée une).
export function applyMovement(db, { productId, type, quantity, reason = '', note = '', createdAt = null }) {
  const product = db.prepare('SELECT id, name, quantity FROM products WHERE id = ?').get(productId);
  if (!product) throw new HttpError(404, 'Produit introuvable.');
  if (quantity > MAX_QUANTITY) {
    throw new HttpError(400, `La quantité ne peut pas dépasser ${MAX_QUANTITY}.`);
  }

  let delta;
  if (type === 'IN') {
    if (quantity < 1) throw new HttpError(400, 'La quantité doit être au moins 1.');
    delta = quantity;
  } else if (type === 'OUT') {
    if (quantity < 1) throw new HttpError(400, 'La quantité doit être au moins 1.');
    if (quantity > product.quantity) {
      throw new HttpError(400,
        `Stock insuffisant pour « ${product.name} » : il reste ${product.quantity} unité(s).`);
    }
    delta = -quantity;
  } else if (type === 'ADJUST') {
    delta = quantity - product.quantity;
    if (delta === 0) {
      throw new HttpError(400, `Le stock de « ${product.name} » est déjà à ${quantity}.`);
    }
  } else {
    throw new HttpError(400, 'Type de mouvement invalide (IN, OUT ou ADJUST).');
  }

  const stockAfter = product.quantity + delta;
  const now = createdAt || nowIso();
  const info = db.prepare(`
    INSERT INTO movements (product_id, type, quantity, delta, stock_after, reason, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(productId, type, quantity, delta, stockAfter, reason, note, now);
  db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?')
    .run(stockAfter, now, productId);
  return info.lastInsertRowid;
}

export function registerMovements(router, db) {
  router.get('/api/movements', (req, res, { query }) => {
    const where = [];
    const args = [];

    const productId = Number(query.get('product_id'));
    if (Number.isInteger(productId) && productId > 0) {
      where.push('m.product_id = ?');
      args.push(productId);
    }
    const typeRaw = (query.get('type') || '').trim();
    const type = typeRaw.toUpperCase();
    if (typeRaw !== '' && !TYPES.includes(type)) {
      throw new HttpError(400, 'Type de mouvement invalide (IN, OUT ou ADJUST).');
    }
    if (type !== '') {
      where.push('m.type = ?');
      args.push(type);
    }
    const q = (query.get('q') || '').trim();
    if (q !== '') {
      // Échappe les jokers LIKE pour que « % » et « _ » soient cherchés littéralement.
      where.push("(p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\' OR m.reason LIKE ? ESCAPE '\\' OR m.note LIKE ? ESCAPE '\\')");
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      args.push(like, like, like, like);
    }
    // Bornes de dates (YYYY-MM-DD) interprétées en jours UTC comme created_at.
    const from = query.get('from');
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      where.push("date(m.created_at) >= ?");
      args.push(from);
    }
    const to = query.get('to');
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      where.push("date(m.created_at) <= ?");
      args.push(to);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { page, perPage, offset } = vPagination(query, { perPageDef: 25, perPageMax: 200 });

    const total = db.prepare(`
      SELECT COUNT(*) AS n
      FROM movements m
      JOIN products p ON p.id = m.product_id
      ${whereSql}
    `).get(...args).n;

    const items = db.prepare(`
      SELECT m.*, p.name AS product_name, p.sku AS product_sku
      FROM movements m
      JOIN products p ON p.id = m.product_id
      ${whereSql}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ? OFFSET ?
    `).all(...args, perPage, offset);

    sendJson(res, 200, {
      items,
      total,
      page,
      per_page: perPage,
      pages: Math.max(1, Math.ceil(total / perPage)),
    });
  });

  router.post('/api/movements', async (req, res) => {
    const body = await readJsonBody(req);
    const productId = vInt(body, 'product_id', { required: true, min: 1, label: 'produit' });
    const type = vStr(body, 'type', { required: true, max: 10, label: 'type' }).toUpperCase();
    if (!TYPES.includes(type)) {
      throw new HttpError(400, 'Type de mouvement invalide (IN, OUT ou ADJUST).');
    }
    const quantity = vInt(body, 'quantity', {
      required: true, min: 0, max: 99999999,
      label: type === 'ADJUST' ? 'nouveau stock' : 'quantité',
    });
    const reason = vStr(body, 'reason', { max: 200, label: 'motif' });
    const note = vStr(body, 'note', { max: 1000 });

    const movementId = transaction(db, () =>
      applyMovement(db, { productId, type, quantity, reason, note }));

    const movement = db.prepare(`
      SELECT m.*, p.name AS product_name, p.sku AS product_sku
      FROM movements m JOIN products p ON p.id = m.product_id
      WHERE m.id = ?
    `).get(movementId);
    sendJson(res, 201, movement);
  });

  router.get('/api/movements/:id', (req, res, { params }) => {
    const id = vRouteId(params.id);
    const movement = db.prepare(`
      SELECT m.*, p.name AS product_name, p.sku AS product_sku
      FROM movements m JOIN products p ON p.id = m.product_id
      WHERE m.id = ?
    `).get(id);
    if (!movement) throw new HttpError(404, 'Mouvement introuvable.');
    sendJson(res, 200, movement);
  });
}
