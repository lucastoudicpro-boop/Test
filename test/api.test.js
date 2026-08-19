import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

let server;
let base;

before(async () => {
  server = createApp({ dbPath: ':memory:' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  server.db.close();
});

async function call(path, { method = 'GET', body, contentType } = {}) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
    options.headers['Content-Type'] = contentType || 'application/json';
  }
  const res = await fetch(base + path, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* CSV ou HTML */ }
  return { status: res.status, json, text, headers: res.headers };
}

// ————— Statique —————

test('la page d’accueil sert le HTML de l’application', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Gestion de Stock/);
  assert.match(res.headers.get('content-type'), /text\/html/);
});

test('une route inconnue hors API renvoie l’application (SPA)', async () => {
  const res = await fetch(base + '/nimporte-quoi');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Gestion de Stock/);
});

test('la traversée de chemin est bloquée', async () => {
  const res = await fetch(base + '/..%2f..%2f..%2fetc%2fpasswd');
  const text = await res.text();
  assert.ok(!text.includes('root:'), 'ne doit jamais servir /etc/passwd');
});

test('une route API inconnue renvoie un 404 JSON', async () => {
  const { status, json } = await call('/api/inexistant');
  assert.equal(status, 404);
  assert.ok(json.error);
});

// ————— Catégories —————

let categoryId;

test('création d’une catégorie', async () => {
  const { status, json } = await call('/api/categories', {
    method: 'POST',
    body: { name: 'Papeterie', description: 'Fournitures' },
  });
  assert.equal(status, 201);
  assert.equal(json.name, 'Papeterie');
  categoryId = json.id;
});

test('doublon de catégorie refusé (409), insensible à la casse', async () => {
  const { status, json } = await call('/api/categories', {
    method: 'POST',
    body: { name: 'PAPETERIE' },
  });
  assert.equal(status, 409);
  assert.match(json.error, /existe déjà/);
});

test('catégorie sans nom refusée (400)', async () => {
  const { status } = await call('/api/categories', { method: 'POST', body: { name: '   ' } });
  assert.equal(status, 400);
});

test('modification d’une catégorie', async () => {
  const { status, json } = await call(`/api/categories/${categoryId}`, {
    method: 'PUT',
    body: { name: 'Papeterie & Bureau', description: 'Mis à jour' },
  });
  assert.equal(status, 200);
  assert.equal(json.name, 'Papeterie & Bureau');
});

// ————— Fournisseurs —————

let supplierId;

test('création d’un fournisseur', async () => {
  const { status, json } = await call('/api/suppliers', {
    method: 'POST',
    body: { name: 'Bureau Plus', email: 'contact@bureauplus.example', phone: '01 02 03 04 05' },
  });
  assert.equal(status, 201);
  supplierId = json.id;
});

test('e-mail de fournisseur invalide refusé (400)', async () => {
  const { status, json } = await call('/api/suppliers', {
    method: 'POST',
    body: { name: 'Mauvais Email', email: 'pas-un-email' },
  });
  assert.equal(status, 400);
  assert.match(json.error, /e-mail/);
});

// ————— Produits —————

let productId;

test('création d’un produit avec stock initial et mouvement automatique', async () => {
  const { status, json } = await call('/api/products', {
    method: 'POST',
    body: {
      sku: 'TEST-001',
      name: 'Ramette A4',
      category_id: categoryId,
      supplier_id: supplierId,
      purchase_price: 3.2,
      sale_price: 5.9,
      quantity: 50,
      min_quantity: 10,
      location: 'A-01',
    },
  });
  assert.equal(status, 201);
  assert.equal(json.quantity, 50);
  assert.equal(json.stock_status, 'ok');
  assert.equal(json.category_name, 'Papeterie & Bureau');
  productId = json.id;

  const detail = await call(`/api/products/${productId}`);
  assert.equal(detail.json.movements.length, 1);
  assert.equal(detail.json.movements[0].type, 'IN');
  assert.equal(detail.json.movements[0].reason, 'Stock initial');
});

test('SKU dupliqué refusé (409)', async () => {
  const { status } = await call('/api/products', {
    method: 'POST',
    body: { sku: 'test-001', name: 'Autre produit' },
  });
  assert.equal(status, 409);
});

test('SKU auto-généré quand absent', async () => {
  const { status, json } = await call('/api/products', {
    method: 'POST',
    body: { name: 'Produit sans SKU' },
  });
  assert.equal(status, 201);
  assert.match(json.sku, /^PRD-\d{6}$/);
  assert.equal(json.stock_status, 'out');
});

test('catégorie inexistante refusée (400)', async () => {
  const { status } = await call('/api/products', {
    method: 'POST',
    body: { name: 'X', category_id: 99999 },
  });
  assert.equal(status, 400);
});

test('prix négatif refusé (400)', async () => {
  const { status } = await call('/api/products', {
    method: 'POST',
    body: { name: 'X', purchase_price: -5 },
  });
  assert.equal(status, 400);
});

test('recherche et filtres de produits', async () => {
  const byQ = await call('/api/products?q=ramette');
  assert.equal(byQ.json.total, 1);
  assert.equal(byQ.json.items[0].sku, 'TEST-001');

  const byCat = await call(`/api/products?category_id=${categoryId}`);
  assert.equal(byCat.json.total, 1);

  const byStock = await call('/api/products?stock=out');
  assert.ok(byStock.json.items.every((p) => p.quantity === 0));
});

test('tri et pagination', async () => {
  const { json } = await call('/api/products?sort=quantity&dir=desc&per_page=1&page=1');
  assert.equal(json.per_page, 1);
  assert.equal(json.items.length, 1);
  assert.equal(json.items[0].quantity, 50);
  assert.ok(json.pages >= 2);
});

test('la modification d’un produit n’altère jamais le stock', async () => {
  const { status, json } = await call(`/api/products/${productId}`, {
    method: 'PUT',
    body: {
      sku: 'TEST-001',
      name: 'Ramette A4 Premium',
      quantity: 99999,
      purchase_price: 3.5,
      sale_price: 6.5,
      min_quantity: 10,
    },
  });
  assert.equal(status, 200);
  assert.equal(json.name, 'Ramette A4 Premium');
  assert.equal(json.quantity, 50, 'le stock ne doit pas changer via PUT');
});

test('produit introuvable (404)', async () => {
  assert.equal((await call('/api/products/424242')).status, 404);
  assert.equal((await call('/api/products/abc')).status, 404);
});

// ————— Mouvements —————

test('entrée de stock', async () => {
  const { status, json } = await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'IN', quantity: 25, reason: 'Achat fournisseur' },
  });
  assert.equal(status, 201);
  assert.equal(json.delta, 25);
  assert.equal(json.stock_after, 75);
});

test('sortie de stock', async () => {
  const { status, json } = await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'OUT', quantity: 30, reason: 'Vente' },
  });
  assert.equal(status, 201);
  assert.equal(json.delta, -30);
  assert.equal(json.stock_after, 45);
});

test('sortie supérieure au stock refusée (400) et stock inchangé', async () => {
  const { status, json } = await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'OUT', quantity: 1000 },
  });
  assert.equal(status, 400);
  assert.match(json.error, /Stock insuffisant/);
  const product = await call(`/api/products/${productId}`);
  assert.equal(product.json.quantity, 45);
});

test('ajustement d’inventaire', async () => {
  const { status, json } = await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'ADJUST', quantity: 40, reason: 'Inventaire' },
  });
  assert.equal(status, 201);
  assert.equal(json.delta, -5);
  assert.equal(json.stock_after, 40);
});

test('ajustement à la valeur actuelle refusé (400)', async () => {
  const { status } = await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'ADJUST', quantity: 40 },
  });
  assert.equal(status, 400);
});

test('mouvement sur produit inexistant (404)', async () => {
  const { status } = await call('/api/movements', {
    method: 'POST',
    body: { product_id: 424242, type: 'IN', quantity: 1 },
  });
  assert.equal(status, 404);
});

test('type de mouvement invalide (400)', async () => {
  const { status } = await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'TRUC', quantity: 1 },
  });
  assert.equal(status, 400);
});

test('historique filtré par produit et par type', async () => {
  const byProduct = await call(`/api/movements?product_id=${productId}`);
  // Stock initial + entrée + sortie + ajustement = 4 mouvements.
  assert.equal(byProduct.json.total, 4);
  assert.ok(byProduct.json.items.every((m) => m.product_id === productId));

  const byType = await call(`/api/movements?product_id=${productId}&type=OUT`);
  assert.equal(byType.json.total, 1);
  assert.equal(byType.json.items[0].delta, -30);
});

test('le seuil d’alerte déclenche le statut « stock bas »', async () => {
  await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'ADJUST', quantity: 5, reason: 'Test seuil' },
  });
  const { json } = await call(`/api/products/${productId}`);
  assert.equal(json.stock_status, 'low');
  const alerts = await call('/api/products?stock=alert');
  assert.ok(alerts.json.items.some((p) => p.id === productId));
});

// ————— Tableau de bord —————

test('le tableau de bord agrège les bonnes données', async () => {
  const { status, json } = await call('/api/dashboard');
  assert.equal(status, 200);
  assert.ok(json.totals.product_count >= 2);
  assert.ok(json.totals.stock_value_purchase > 0);
  assert.equal(json.chart.length, 30);
  assert.ok(json.recent_movements.length > 0);
  assert.ok(json.low_stock.some((p) => p.id === productId));
  const totalIn = json.chart.reduce((sum, d) => sum + d.in_units, 0);
  assert.ok(totalIn > 0, 'les entrées du jour doivent apparaître dans le graphique');
});

// ————— Export / Import —————

test('export CSV des produits (séparateur ; et BOM)', async () => {
  const res = await fetch(base + '/api/export/products.csv');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  // res.text() retire silencieusement le BOM : v\u00E9rification sur les octets bruts.
  const buf = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...buf.subarray(0, 3)], [0xEF, 0xBB, 0xBF], 'doit commencer par un BOM UTF-8');
  const text = buf.toString('utf8');
  assert.match(text, /SKU;Nom;/);
  assert.match(text, /TEST-001/);
});

test('export CSV des mouvements', async () => {
  const { status, text } = await call('/api/export/movements.csv');
  assert.equal(status, 200);
  assert.match(text, /Entrée|Sortie|Ajustement/);
});

test('import CSV : créations, mises à jour et erreurs par ligne', async () => {
  const csv = [
    'SKU;Nom;Catégorie;Fournisseur;Prix d\'achat;Prix de vente;Quantité;Seuil d\'alerte',
    'IMP-001;Souris sans fil;Électronique;TechDistrib;9,90;19,90;30;5',
    'TEST-001;Ramette A4 (importée);;;3,40;6,90;12;10',
    ';Sans nom ni sku;;;abc;;;',
    'IMP-002;;;;1;2;5;1',
  ].join('\r\n');
  const { status, json } = await call('/api/import/products', {
    method: 'POST', body: csv, contentType: 'text/csv',
  });
  assert.equal(status, 200);
  assert.equal(json.created, 1);
  assert.equal(json.updated, 1);
  assert.equal(json.errors.length, 2);

  // La catégorie et le fournisseur ont été créés à la volée.
  const cats = await call('/api/categories');
  assert.ok(cats.json.items.some((c) => c.name === 'Électronique'));

  // Le produit importé existe avec le bon stock (via mouvement).
  const imported = await call('/api/products?q=IMP-001');
  assert.equal(imported.json.items[0].quantity, 30);

  // Le produit existant a été mis à jour et son stock ajusté à 12.
  const updated = await call(`/api/products/${productId}`);
  assert.equal(updated.json.name, 'Ramette A4 (importée)');
  assert.equal(updated.json.quantity, 12);
  assert.ok(updated.json.movements.some((m) => m.reason === 'Import CSV'));
});

test('le modèle CSV d’import est téléchargeable', async () => {
  const { status, text } = await call('/api/import/template.csv');
  assert.equal(status, 200);
  assert.match(text, /SKU;Nom/);
});

// ————— Suppressions —————

test('suppression d’un produit et de son historique (cascade)', async () => {
  const created = await call('/api/products', {
    method: 'POST',
    body: { name: 'À supprimer', quantity: 5 },
  });
  const id = created.json.id;
  const del = await call(`/api/products/${id}`, { method: 'DELETE' });
  assert.equal(del.status, 204);
  assert.equal((await call(`/api/products/${id}`)).status, 404);
  const movements = await call(`/api/movements?product_id=${id}`);
  assert.equal(movements.json.total, 0);
});

test('suppression d’une catégorie : les produits passent en « sans catégorie »', async () => {
  const del = await call(`/api/categories/${categoryId}`, { method: 'DELETE' });
  assert.equal(del.status, 204);
  const product = await call(`/api/products/${productId}`);
  assert.equal(product.json.category_id, null);
  assert.equal(product.json.category_name, null);
});

test('corps JSON invalide refusé (400)', async () => {
  const { status } = await call('/api/categories', {
    method: 'POST', body: '{invalide', contentType: 'application/json',
  });
  assert.equal(status, 400);
});
