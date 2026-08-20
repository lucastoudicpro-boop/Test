import { HttpError, sendJson, sendCsv, readBody, assertContentType } from '../http.js';
import { toCsv, parseCsv } from '../csv.js';
import { transaction, nowIso } from '../db.js';
import { applyMovement } from './movements.js';
import { generateSku } from './products.js';

const TYPE_LABELS = { IN: 'Entrée', OUT: 'Sortie', ADJUST: 'Ajustement' };

function today() {
  return new Date().toISOString().slice(0, 10);
}

// En-têtes acceptés à l'import (insensible à la casse et aux accents usuels).
const IMPORT_HEADERS = {
  sku: ['sku', 'reference', 'référence', 'ref'],
  name: ['nom', 'name', 'produit', 'designation', 'désignation'],
  description: ['description'],
  category: ['categorie', 'catégorie', 'category'],
  supplier: ['fournisseur', 'supplier'],
  purchase_price: ["prix d'achat", 'prix achat', 'purchase_price', 'prix_achat'],
  sale_price: ['prix de vente', 'prix vente', 'sale_price', 'prix_vente'],
  quantity: ['quantite', 'quantité', 'stock', 'quantity'],
  min_quantity: ['seuil', "seuil d'alerte", 'seuil alerte', 'min_quantity', 'stock mini', 'stock minimum'],
  location: ['emplacement', 'location'],
};

function normalizeHeader(header) {
  return header.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function mapHeaders(headerRow) {
  const mapping = {};
  headerRow.forEach((raw, index) => {
    const normalized = normalizeHeader(raw);
    for (const [field, aliases] of Object.entries(IMPORT_HEADERS)) {
      if (aliases.some((a) => normalizeHeader(a) === normalized)) {
        if (mapping[field] === undefined) mapping[field] = index;
      }
    }
  });
  return mapping;
}

// Même borne que l'API (vInt/vNum max) : une quantité > 2^53 stockée en base
// rendrait toutes les lectures impossibles (RangeError de node:sqlite).
const MAX_AMOUNT = 99999999;

function parsePrice(value, label, line, def = 0) {
  if (value === undefined || value.trim() === '') return def;
  const num = Number(value.trim().replace(/\s/g, '').replace(',', '.').replace('€', ''));
  if (!Number.isFinite(num) || num < 0 || num > MAX_AMOUNT) {
    throw new Error(`ligne ${line} : ${label} invalide (« ${value} »)`);
  }
  return Math.round(num * 100) / 100;
}

function parseQty(value, label, line, def = 0) {
  if (value === undefined || value.trim() === '') return def;
  const num = Number(value.trim());
  if (!Number.isInteger(num) || num < 0 || num > MAX_AMOUNT) {
    throw new Error(`ligne ${line} : ${label} invalide (« ${value} »)`);
  }
  return num;
}

// Décimales à la virgule pour qu'Excel fr-FR reconnaisse les nombres
// (cohérent avec le modèle d'import, et ré-importable tel quel).
const frMoney = (n) => Number(n).toFixed(2).replace('.', ',');

export function registerData(router, db) {
  router.get('/api/export/products.csv', (req, res) => {
    const rows = db.prepare(`
      SELECT p.sku, p.name, p.description,
             COALESCE(c.name, '') AS category, COALESCE(s.name, '') AS supplier,
             p.purchase_price, p.sale_price, p.quantity, p.min_quantity, p.location,
             ROUND(p.quantity * p.purchase_price, 2) AS stock_value
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      ORDER BY p.name COLLATE NOCASE
    `).all().map((r) => ({
      ...r,
      purchase_price: frMoney(r.purchase_price),
      sale_price: frMoney(r.sale_price),
      stock_value: frMoney(r.stock_value),
    }));
    const csv = toCsv(rows, [
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Nom' },
      { key: 'description', label: 'Description' },
      { key: 'category', label: 'Catégorie' },
      { key: 'supplier', label: 'Fournisseur' },
      { key: 'purchase_price', label: "Prix d'achat" },
      { key: 'sale_price', label: 'Prix de vente' },
      { key: 'quantity', label: 'Quantité' },
      { key: 'min_quantity', label: "Seuil d'alerte" },
      { key: 'location', label: 'Emplacement' },
      { key: 'stock_value', label: 'Valeur du stock' },
    ]);
    sendCsv(res, `produits_${today()}.csv`, csv);
  });

  router.get('/api/export/movements.csv', (req, res) => {
    const rows = db.prepare(`
      SELECT m.created_at, p.sku, p.name, m.type, m.quantity, m.delta, m.stock_after,
             m.reason, m.note
      FROM movements m JOIN products p ON p.id = m.product_id
      ORDER BY m.created_at DESC, m.id DESC
    `).all().map((r) => ({ ...r, type: TYPE_LABELS[r.type] || r.type }));
    const csv = toCsv(rows, [
      { key: 'created_at', label: 'Date (UTC)' },
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Produit' },
      { key: 'type', label: 'Type' },
      { key: 'quantity', label: 'Quantité' },
      { key: 'delta', label: 'Variation' },
      { key: 'stock_after', label: 'Stock après' },
      { key: 'reason', label: 'Motif' },
      { key: 'note', label: 'Note' },
    ]);
    sendCsv(res, `mouvements_${today()}.csv`, csv);
  });

  router.get('/api/import/template.csv', (req, res) => {
    const csv = toCsv([
      {
        sku: 'EX-0001', name: 'Produit exemple', description: 'Description libre',
        category: 'Papeterie', supplier: 'Fournisseur SARL',
        purchase_price: '2,50', sale_price: '4,90', quantity: 100,
        min_quantity: 10, location: 'A-01',
      },
    ], [
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Nom' },
      { key: 'description', label: 'Description' },
      { key: 'category', label: 'Catégorie' },
      { key: 'supplier', label: 'Fournisseur' },
      { key: 'purchase_price', label: "Prix d'achat" },
      { key: 'sale_price', label: 'Prix de vente' },
      { key: 'quantity', label: 'Quantité' },
      { key: 'min_quantity', label: "Seuil d'alerte" },
      { key: 'location', label: 'Emplacement' },
    ]);
    sendCsv(res, 'modele_import_produits.csv', csv);
  });

  // Import produits : SKU existant -> mise à jour (+ ajustement de stock),
  // SKU nouveau -> création. Catégories/fournisseurs créés à la volée par nom.
  router.post('/api/import/products', async (req, res) => {
    // Refuser les Content-Type « simple request » (formulaires) bloque le CSRF.
    assertContentType(req, ['text/csv', 'application/csv'],
      'En-tête Content-Type text/csv requis.');
    const raw = (await readBody(req)).toString('utf8');
    if (raw.trim() === '') throw new HttpError(400, 'Le fichier CSV est vide.');
    const rows = parseCsv(raw);
    if (rows.length < 2) {
      throw new HttpError(400, 'Le fichier doit contenir une ligne d’en-têtes et au moins une ligne de données.');
    }
    const headersNorm = rows[0].map(normalizeHeader);
    if (headersNorm.includes('variation') || headersNorm.includes('stock apres')
      || headersNorm.includes('date (utc)')) {
      throw new HttpError(400,
        'Ce fichier ressemble à un export de mouvements, pas à un fichier d’import de produits. '
        + 'Utilisez un fichier au format du modèle (colonnes SKU, Nom, Quantité…).');
    }
    const mapping = mapHeaders(rows[0]);
    if (mapping.name === undefined && mapping.sku === undefined) {
      throw new HttpError(400, 'Le fichier doit contenir au moins une colonne « Nom » ou « SKU ».');
    }

    const report = { created: 0, updated: 0, errors: [] };

    const getOrCreateByName = (table, name) => {
      const trimmed = (name || '').trim();
      if (trimmed === '') return null;
      const found = db.prepare(`SELECT id FROM ${table} WHERE name = ? COLLATE NOCASE`).get(trimmed);
      if (found) return found.id;
      return db.prepare(`INSERT INTO ${table} (name) VALUES (?)`).run(trimmed).lastInsertRowid;
    };

    transaction(db, () => {
      for (let i = 1; i < rows.length; i++) {
        const line = rows[i].line ?? i + 1;
        const cell = (field) => (mapping[field] === undefined ? undefined : rows[i][mapping[field]]);
        db.exec('SAVEPOINT import_row');
        try {
          const sku = (cell('sku') || '').trim();
          if (sku.length > 60) throw new Error(`ligne ${line} : SKU trop long (60 caractères maximum)`);
          const existing = sku === ''
            ? undefined
            : db.prepare('SELECT * FROM products WHERE sku = ? COLLATE NOCASE').get(sku);
          // Nom vide sur un SKU connu : on conserve le nom existant (règle
          // « cellule vide = valeur conservée ») ; obligatoire à la création.
          const name = (cell('name') || '').trim() || (existing ? existing.name : '');
          if (name === '') throw new Error(`ligne ${line} : le nom est obligatoire`);
          if (name.length > 200) throw new Error(`ligne ${line} : nom trop long (200 caractères maximum)`);

          // À la mise à jour, une cellule vide conserve la valeur existante
          // (l'import ne peut pas effacer un champ, seulement le remplacer).
          const textCell = (field, current) => {
            const value = (cell(field) || '').trim();
            return value === '' ? current : value;
          };
          const fkCell = (field, table, current) => {
            const value = (cell(field) || '').trim();
            return value === '' ? current : getOrCreateByName(table, value);
          };
          const data = {
            description: textCell('description', existing ? existing.description : '').slice(0, 2000),
            category_id: fkCell('category', 'categories', existing ? existing.category_id : null),
            supplier_id: fkCell('supplier', 'suppliers', existing ? existing.supplier_id : null),
            purchase_price: parsePrice(cell('purchase_price'), "prix d'achat", line,
              existing ? existing.purchase_price : 0),
            sale_price: parsePrice(cell('sale_price'), 'prix de vente', line,
              existing ? existing.sale_price : 0),
            min_quantity: parseQty(cell('min_quantity'), "seuil d'alerte", line,
              existing ? existing.min_quantity : 0),
            location: textCell('location', existing ? existing.location : '').slice(0, 100),
          };

          if (existing) {
            db.prepare(`
              UPDATE products SET name = ?, description = ?, category_id = ?, supplier_id = ?,
                purchase_price = ?, sale_price = ?, min_quantity = ?, location = ?, updated_at = ?
              WHERE id = ?
            `).run(name, data.description, data.category_id, data.supplier_id,
              data.purchase_price, data.sale_price, data.min_quantity, data.location,
              nowIso(), existing.id);
            const qty = parseQty(cell('quantity'), 'quantité', line, existing.quantity);
            if (qty !== existing.quantity) {
              applyMovement(db, {
                productId: existing.id, type: 'ADJUST', quantity: qty, reason: 'Import CSV',
              });
            }
            report.updated++;
          } else {
            const quantity = parseQty(cell('quantity'), 'quantité', line);
            const now = nowIso();
            const finalSku = sku === '' ? generateSku(db) : sku;
            const info = db.prepare(`
              INSERT INTO products (sku, name, description, category_id, supplier_id,
                purchase_price, sale_price, quantity, min_quantity, location, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
            `).run(finalSku, name, data.description, data.category_id, data.supplier_id,
              data.purchase_price, data.sale_price, data.min_quantity, data.location, now, now);
            if (quantity > 0) {
              applyMovement(db, {
                productId: info.lastInsertRowid, type: 'IN', quantity,
                reason: 'Stock initial (import)',
              });
            }
            report.created++;
          }
          db.exec('RELEASE import_row');
        } catch (err) {
          db.exec('ROLLBACK TO import_row');
          db.exec('RELEASE import_row');
          report.errors.push(err.message.startsWith('ligne')
            ? err.message
            : `ligne ${line} : ${err.message}`);
        }
      }
    });

    sendJson(res, 200, report);
  });
}
