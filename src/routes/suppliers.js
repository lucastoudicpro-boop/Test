import { HttpError, sendJson, readJsonBody } from '../http.js';
import { vStr, vRouteId } from '../validate.js';

function isUniqueError(err) {
  return /UNIQUE constraint failed/i.test(err.message || '');
}

function readSupplierBody(body) {
  const email = vStr(body, 'email', { max: 200 });
  if (email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "L'adresse e-mail est invalide.");
  }
  return {
    name: vStr(body, 'name', { required: true, max: 150, label: 'nom' }),
    contact_name: vStr(body, 'contact_name', { max: 150 }),
    email,
    phone: vStr(body, 'phone', { max: 50 }),
    address: vStr(body, 'address', { max: 500 }),
    notes: vStr(body, 'notes', { max: 1000 }),
  };
}

export function registerSuppliers(router, db) {
  router.get('/api/suppliers', (req, res) => {
    const rows = db.prepare(`
      SELECT s.*, COUNT(p.id) AS product_count
      FROM suppliers s
      LEFT JOIN products p ON p.supplier_id = s.id
      GROUP BY s.id
      ORDER BY s.name COLLATE NOCASE
    `).all();
    sendJson(res, 200, { items: rows });
  });

  router.post('/api/suppliers', async (req, res) => {
    const body = await readJsonBody(req);
    const data = readSupplierBody(body);
    try {
      const info = db.prepare(`
        INSERT INTO suppliers (name, contact_name, email, phone, address, notes)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(data.name, data.contact_name, data.email, data.phone, data.address, data.notes);
      sendJson(res, 201, db.prepare('SELECT * FROM suppliers WHERE id = ?').get(info.lastInsertRowid));
    } catch (err) {
      if (isUniqueError(err)) throw new HttpError(409, `Le fournisseur « ${data.name} » existe déjà.`);
      throw err;
    }
  });

  router.put('/api/suppliers/:id', async (req, res, { params }) => {
    const id = vRouteId(params.id);
    const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Fournisseur introuvable.');
    const body = await readJsonBody(req);
    const data = readSupplierBody(body);
    try {
      db.prepare(`
        UPDATE suppliers
        SET name = ?, contact_name = ?, email = ?, phone = ?, address = ?, notes = ?
        WHERE id = ?
      `).run(data.name, data.contact_name, data.email, data.phone, data.address, data.notes, id);
    } catch (err) {
      if (isUniqueError(err)) throw new HttpError(409, `Le fournisseur « ${data.name} » existe déjà.`);
      throw err;
    }
    sendJson(res, 200, db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
  });

  router.delete('/api/suppliers/:id', (req, res, { params }) => {
    const id = vRouteId(params.id);
    const info = db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 'Fournisseur introuvable.');
    res.writeHead(204).end();
  });
}
