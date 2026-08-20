// Tests de régression issus de la revue adversariale.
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
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text, headers: res.headers };
}

let productId;

test('préparation : produits de test', async () => {
  const p1 = await call('/api/products', {
    method: 'POST',
    body: { sku: 'REG-001', name: 'Produit 100% coton', quantity: 10, purchase_price: 3.5 },
  });
  assert.equal(p1.status, 201);
  productId = p1.json.id;
  const p2 = await call('/api/products', {
    method: 'POST',
    body: { sku: 'REG-002', name: 'Autre produit', quantity: 5 },
  });
  assert.equal(p2.status, 201);
});

test('?sort= via la chaîne de prototype ne provoque plus de 500', async () => {
  for (const sort of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'inexistant']) {
    const { status } = await call(`/api/products?sort=${sort}`);
    assert.equal(status, 200, `sort=${sort} doit retomber sur le tri par nom`);
  }
});

test('les jokers LIKE sont cherchés littéralement', async () => {
  // « _ » ne doit plus matcher n'importe quel caractère.
  const underscore = await call('/api/products?q=_');
  assert.equal(underscore.json.total, 0);
  // « % » littéral trouve uniquement « Produit 100% coton ».
  const percent = await call('/api/products?q=%25');
  assert.equal(percent.json.total, 1);
  assert.equal(percent.json.items[0].sku, 'REG-001');
  // Idem côté mouvements (motif contenant %).
  await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'OUT', quantity: 1, reason: 'Promo -50%' },
  });
  const movements = await call('/api/movements?q=50%25');
  assert.equal(movements.json.total, 1);
});

test('filtre de type insensible à la casse, type inconnu refusé', async () => {
  const lower = await call('/api/movements?type=out');
  assert.equal(lower.status, 200);
  assert.ok(lower.json.items.every((m) => m.type === 'OUT'));
  assert.equal(lower.json.total, 1);
  const bad = await call('/api/movements?type=nimporte');
  assert.equal(bad.status, 400);
});

test('Content-Type inattendu refusé sur les endpoints JSON (anti-CSRF)', async () => {
  for (const contentType of ['text/plain', 'application/x-www-form-urlencoded']) {
    const { status } = await call('/api/movements', {
      method: 'POST',
      body: JSON.stringify({ product_id: productId, type: 'OUT', quantity: 1 }),
      contentType,
    });
    assert.equal(status, 415, `${contentType} doit être refusé`);
  }
  // Le stock n'a pas bougé (10 − 1 sortie du test précédent = 9).
  const product = await call(`/api/products/${productId}`);
  assert.equal(product.json.quantity, 9);
});

test('l’import exige un Content-Type CSV', async () => {
  const { status } = await call('/api/import/products', {
    method: 'POST',
    body: 'SKU;Nom\nX-1;Via formulaire',
    contentType: 'text/plain',
  });
  assert.equal(status, 415);
});

test('payloads mal typés refusés (objet comme nom, booléen comme quantité)', async () => {
  const objName = await call('/api/products', { method: 'POST', body: { name: { a: 1 } } });
  assert.equal(objName.status, 400);
  const boolQty = await call('/api/movements', {
    method: 'POST',
    body: { product_id: productId, type: 'IN', quantity: true },
  });
  assert.equal(boolQty.status, 400);
  const boolFk = await call('/api/products', { method: 'POST', body: { name: 'X', category_id: true } });
  assert.equal(boolFk.status, 400);
});

test('HEAD est accepté sur les routes GET, 405 annonce Allow', async () => {
  const head = await fetch(base + '/api/products', { method: 'HEAD' });
  assert.equal(head.status, 200);
  const wrong = await fetch(base + '/api/dashboard', { method: 'DELETE' });
  assert.equal(wrong.status, 405);
  assert.match(wrong.headers.get('allow'), /GET/);
});

test('quantité d’import démesurée rejetée ligne par ligne', async () => {
  const csv = 'SKU;Nom;Quantité\nREG-BIG;Énorme;10000000000000000\nREG-OK;Normal;7';
  const { status, json } = await call('/api/import/products', {
    method: 'POST', body: csv, contentType: 'text/csv',
  });
  assert.equal(status, 200);
  assert.equal(json.created, 1);
  assert.equal(json.errors.length, 1);
  assert.match(json.errors[0], /quantité invalide/);
  // L'application reste lisible après l'import.
  assert.equal((await call('/api/dashboard')).status, 200);
  assert.equal((await call('/api/products?q=REG-BIG')).json.total, 0);
});

test('un export de mouvements est refusé par l’import produits', async () => {
  const movementsCsv = (await call('/api/export/movements.csv')).text;
  const { status, json } = await call('/api/import/products', {
    method: 'POST', body: movementsCsv, contentType: 'text/csv',
  });
  assert.equal(status, 400);
  assert.match(json.error, /export de mouvements/);
});

test('mise à jour par SKU sans colonne Nom (recomptage simple)', async () => {
  const csv = 'SKU;Quantité\nREG-001;42';
  const { status, json } = await call('/api/import/products', {
    method: 'POST', body: csv, contentType: 'text/csv',
  });
  assert.equal(status, 200);
  assert.equal(json.updated, 1);
  const product = await call(`/api/products/${productId}`);
  assert.equal(product.json.quantity, 42);
  assert.equal(product.json.name, 'Produit 100% coton', 'le nom est conservé');
});

test('les numéros de ligne du rapport correspondent au fichier réel', async () => {
  // Ligne 1 : en-têtes ; lignes 2-3 : champ multi-ligne valide ;
  // lignes 4-5 : vides ; ligne 6 : quantité invalide.
  const csv = 'SKU;Nom;Quantité\r\nREG-ML;"Multi\nligne";2\r\n\r\n\r\nREG-BAD;Cassé;-9';
  const { json } = await call('/api/import/products', {
    method: 'POST', body: csv, contentType: 'text/csv',
  });
  assert.equal(json.created, 1);
  assert.equal(json.errors.length, 1);
  assert.match(json.errors[0], /^ligne 6/);
});

test('export produits : décimales à la virgule (Excel fr) et anti-formule', async () => {
  await call('/api/products', {
    method: 'POST',
    body: { sku: 'REG-INJ', name: '=1+2', quantity: 1, purchase_price: 3.5 },
  });
  const { text } = await call('/api/export/products.csv');
  assert.match(text, /3,50/, 'les prix doivent utiliser la virgule décimale');
  assert.ok(!/(^|;)=1\+2/m.test(text), 'une cellule commençant par = doit être neutralisée');
  assert.match(text, /'=1\+2/, 'préfixe apostrophe attendu');
});

test('corps de 9 Mo : le 413 français est réellement délivré', async () => {
  const big = 'x'.repeat(9 * 1024 * 1024);
  const { status, json } = await call('/api/import/products', {
    method: 'POST', body: big, contentType: 'text/csv',
  });
  assert.equal(status, 413);
  assert.match(json.error, /volumineux/);
});
