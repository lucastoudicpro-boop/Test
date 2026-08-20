import { HttpError, sendJson, readJsonBody } from '../http.js';
import { vStr, vNum, vInt, vFk, vRouteId, vPagination } from '../validate.js';
import { transaction, nowIso } from '../db.js';

function isUniqueError(err) {
  return /UNIQUE constraint failed/i.test(err.message || '');
}

// Statut de stock : rupture (0), alerte (<= seuil mini, seuil défini), ok.
const STATUS_SQL = `
  CASE
    WHEN p.quantity = 0 THEN 'out'
    WHEN p.min_quantity > 0 AND p.quantity <= p.min_quantity THEN 'low'
    ELSE 'ok'
  END
`;

const SORTS = {
  name: 'p.name COLLATE NOCASE',
  sku: 'p.sku COLLATE NOCASE',
  quantity: 'p.quantity',
  purchase_price: 'p.purchase_price',
  sale_price: 'p.sale_price',
  updated_at: 'p.updated_at',
  category: 'c.name COLLATE NOCASE',
  supplier: 's.name COLLATE NOCASE',
  stock_value: 'p.quantity * p.purchase_price',
};

function assertFkExists(db, table, id, message) {
  if (id === null) return null;
  const row = db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw new HttpError(400, message);
  return id;
}

function readProductBody(db, body) {
  return {
    sku: vStr(body, 'sku', { max: 60, label: 'référence (SKU)' }),
    name: vStr(body, 'name', { required: true, max: 200, label: 'nom' }),
    description: vStr(body, 'description', { max: 2000 }),
    category_id: assertFkExists(db, 'categories', vFk(body, 'category_id', 'catégorie'),
      'La catégorie sélectionnée n’existe pas.'),
    supplier_id: assertFkExists(db, 'suppliers', vFk(body, 'supplier_id', 'fournisseur'),
      'Le fournisseur sélectionné n’existe pas.'),
    purchase_price: vNum(body, 'purchase_price', { min: 0, max: 99999999, label: 'prix d’achat' }),
    sale_price: vNum(body, 'sale_price', { min: 0, max: 99999999, label: 'prix de vente' }),
    min_quantity: vInt(body, 'min_quantity', { min: 0, max: 99999999, label: 'seuil d’alerte' }),
    location: vStr(body, 'location', { max: 100 }),
  };
}

export function generateSku(db) {
  for (let i = 0; i < 100; i++) {
    const candidate = `PRD-${String(Math.floor(Math.random() * 1000000)).padStart(6, '0')}`;
    if (!db.prepare('SELECT id FROM products WHERE sku = ?').get(candidate)) return candidate;
  }
  throw new HttpError(500, 'Impossible de générer une référence unique.');
}

export function getProductFull(db, id) {
  return db.prepare(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name,
           ${STATUS_SQL} AS stock_status
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.id = ?
  `).get(id);
}

export function registerProducts(router, db) {
  router.get('/api/products', (req, res, { query }) => {
    const where = [];
    const args = [];

    const q = (query.get('q') || '').trim();
    if (q !== '') {
      // Échappe les jokers LIKE pour que « % » et « _ » soient cherchés littéralement.
      where.push("(p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR p.location LIKE ? ESCAPE '\\')");
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      args.push(like, like, like, like);
    }
    const categoryId = Number(query.get('category_id'));
    if (Number.isInteger(categoryId) && categoryId > 0) {
      where.push('p.category_id = ?');
      args.push(categoryId);
    }
    const supplierId = Number(query.get('supplier_id'));
    if (Number.isInteger(supplierId) && supplierId > 0) {
      where.push('p.supplier_id = ?');
      args.push(supplierId);
    }
    const stock = query.get('stock');
    if (stock === 'out') where.push('p.quantity = 0');
    else if (stock === 'low') where.push('p.quantity > 0 AND p.min_quantity > 0 AND p.quantity <= p.min_quantity');
    else if (stock === 'alert') where.push("(p.quantity = 0 OR (p.min_quantity > 0 AND p.quantity <= p.min_quantity))");
    else if (stock === 'ok') where.push("(p.quantity > 0 AND (p.min_quantity = 0 OR p.quantity > p.min_quantity))");

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    // Object.hasOwn : sans lui, ?sort=constructor traverserait la chaîne de
    // prototype et injecterait du code source de fonction dans le ORDER BY.
    const sortParam = query.get('sort');
    const sortKey = sortParam !== null && Object.hasOwn(SORTS, sortParam) ? sortParam : 'name';
    const dir = query.get('dir') === 'desc' ? 'DESC' : 'ASC';
    const { page, perPage, offset } = vPagination(query);

    const total = db.prepare(`
      SELECT COUNT(*) AS n
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      ${whereSql}
    `).get(...args).n;

    const items = db.prepare(`
      SELECT p.*, c.name AS category_name, s.name AS supplier_name,
             ${STATUS_SQL} AS stock_status
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      ${whereSql}
      ORDER BY ${SORTS[sortKey]} ${dir}, p.id ASC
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

  router.get('/api/products/:id', (req, res, { params }) => {
    const id = vRouteId(params.id);
    const product = getProductFull(db, id);
    if (!product) throw new HttpError(404, 'Produit introuvable.');
    const movements = db.prepare(`
      SELECT * FROM movements WHERE product_id = ? ORDER BY created_at DESC, id DESC LIMIT 10
    `).all(id);
    const stats = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0) AS total_in,
        COALESCE(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END), 0) AS total_out,
        COUNT(*) AS movement_count
      FROM movements WHERE product_id = ?
    `).get(id);
    sendJson(res, 200, { ...product, movements, stats });
  });

  router.post('/api/products', async (req, res) => {
    const body = await readJsonBody(req);
    const data = readProductBody(db, body);
    const quantity = vInt(body, 'quantity', { min: 0, max: 99999999, label: 'stock initial' });
    const sku = data.sku === '' ? generateSku(db) : data.sku;

    let id;
    try {
      id = transaction(db, () => {
        const now = nowIso();
        const info = db.prepare(`
          INSERT INTO products
            (sku, name, description, category_id, supplier_id, purchase_price,
             sale_price, quantity, min_quantity, location, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(sku, data.name, data.description, data.category_id, data.supplier_id,
          data.purchase_price, data.sale_price, quantity, data.min_quantity,
          data.location, now, now);
        const productId = info.lastInsertRowid;
        if (quantity > 0) {
          db.prepare(`
            INSERT INTO movements (product_id, type, quantity, delta, stock_after, reason, created_at)
            VALUES (?, 'IN', ?, ?, ?, 'Stock initial', ?)
          `).run(productId, quantity, quantity, quantity, now);
        }
        return productId;
      });
    } catch (err) {
      if (isUniqueError(err)) throw new HttpError(409, `La référence « ${sku} » est déjà utilisée.`);
      throw err;
    }
    sendJson(res, 201, getProductFull(db, id));
  });

  router.put('/api/products/:id', async (req, res, { params }) => {
    const id = vRouteId(params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Produit introuvable.');
    const body = await readJsonBody(req);
    const data = readProductBody(db, body);
    const sku = data.sku === '' ? existing.sku : data.sku;
    // Le stock ne se modifie jamais ici : uniquement via les mouvements.
    try {
      db.prepare(`
        UPDATE products
        SET sku = ?, name = ?, description = ?, category_id = ?, supplier_id = ?,
            purchase_price = ?, sale_price = ?, min_quantity = ?, location = ?,
            updated_at = ?
        WHERE id = ?
      `).run(sku, data.name, data.description, data.category_id, data.supplier_id,
        data.purchase_price, data.sale_price, data.min_quantity, data.location,
        nowIso(), id);
    } catch (err) {
      if (isUniqueError(err)) throw new HttpError(409, `La référence « ${sku} » est déjà utilisée.`);
      throw err;
    }
    sendJson(res, 200, getProductFull(db, id));
  });

  router.delete('/api/products/:id', (req, res, { params }) => {
    const id = vRouteId(params.id);
    const info = db.prepare('DELETE FROM products WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 'Produit introuvable.');
    res.writeHead(204).end();
  });
}
