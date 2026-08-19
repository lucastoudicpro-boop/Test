import { HttpError, sendJson, readJsonBody } from '../http.js';
import { vStr, vRouteId } from '../validate.js';
import { nowIso } from '../db.js';

function isUniqueError(err) {
  return /UNIQUE constraint failed/i.test(err.message || '');
}

export function registerCategories(router, db) {
  router.get('/api/categories', (req, res) => {
    const rows = db.prepare(`
      SELECT c.*, COUNT(p.id) AS product_count
      FROM categories c
      LEFT JOIN products p ON p.category_id = c.id
      GROUP BY c.id
      ORDER BY c.name COLLATE NOCASE
    `).all();
    sendJson(res, 200, { items: rows });
  });

  router.post('/api/categories', async (req, res) => {
    const body = await readJsonBody(req);
    const name = vStr(body, 'name', { required: true, max: 100, label: 'nom' });
    const description = vStr(body, 'description', { max: 500 });
    try {
      const info = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)')
        .run(name, description);
      const row = db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid);
      sendJson(res, 201, row);
    } catch (err) {
      if (isUniqueError(err)) throw new HttpError(409, `La catégorie « ${name} » existe déjà.`);
      throw err;
    }
  });

  router.put('/api/categories/:id', async (req, res, { params }) => {
    const id = vRouteId(params.id);
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Catégorie introuvable.');
    const body = await readJsonBody(req);
    const name = vStr(body, 'name', { required: true, max: 100, label: 'nom' });
    const description = vStr(body, 'description', { max: 500, def: existing.description });
    try {
      db.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?')
        .run(name, description, id);
    } catch (err) {
      if (isUniqueError(err)) throw new HttpError(409, `La catégorie « ${name} » existe déjà.`);
      throw err;
    }
    sendJson(res, 200, db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  });

  router.delete('/api/categories/:id', (req, res, { params }) => {
    const id = vRouteId(params.id);
    const info = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 'Catégorie introuvable.');
    // Les produits liés passent en « sans catégorie » (ON DELETE SET NULL),
    // mais updated_at n'a pas besoin de bouger : le produit lui-même est inchangé.
    res.writeHead(204).end();
  });
}
