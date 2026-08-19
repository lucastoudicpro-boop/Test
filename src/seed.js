// Charge des données de démonstration réalistes.
// Usage : npm run seed          (refuse si des produits existent déjà)
//         npm run seed -- --force  (vide la base puis recharge)
import { openDb, transaction } from './db.js';
import { applyMovement } from './routes/movements.js';

const DB_PATH = process.env.DB_PATH || 'data/stock.db';
const FORCE = process.argv.includes('--force');

const db = openDb(DB_PATH);

const existing = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
if (existing > 0 && !FORCE) {
  console.error(`La base contient déjà ${existing} produit(s).`);
  console.error('Relancez avec « npm run seed -- --force » pour tout remplacer.');
  process.exit(1);
}

const CATEGORIES = [
  ['Papeterie', 'Fournitures de bureau et papeterie'],
  ['Électronique', 'Matériel et accessoires électroniques'],
  ['Mobilier', 'Mobilier de bureau'],
  ['Consommables', "Cartouches, piles et consommables d'impression"],
  ['Hygiène & Entretien', "Produits d'entretien et d'hygiène"],
];

const SUPPLIERS = [
  ['Bureau Plus SARL', 'Marie Lefèvre', 'contact@bureauplus.example', '01 44 55 66 77', '12 rue de la Papeterie, 75011 Paris'],
  ['TechDistrib', 'Karim Benali', 'ventes@techdistrib.example', '04 78 12 34 56', '45 avenue des Frères Lumière, 69008 Lyon'],
  ['Mobilier Pro', 'Sophie Garnier', 'commande@mobilierpro.example', '02 40 11 22 33', '8 boulevard Industriel, 44300 Nantes'],
  ['Hygiène Direct', 'Paul Rousseau', 'info@hygienedirect.example', '03 20 99 88 77', '3 rue des Ateliers, 59000 Lille'],
];

// [nom, catégorie, fournisseur, achat, vente, seuil, emplacement, stock cible]
const PRODUCTS = [
  ['Ramette papier A4 80 g (500 f.)', 0, 0, 3.20, 5.90, 20, 'A-01', 145],
  ['Stylo bille bleu (boîte de 50)', 0, 0, 8.50, 14.90, 10, 'A-02', 32],
  ['Cahier spirale A5 (lot de 5)', 0, 0, 6.00, 10.50, 8, 'A-03', 24],
  ['Surligneurs assortis (pochette de 6)', 0, 0, 3.80, 6.90, 6, 'A-04', 18],
  ['Classeur à levier dos 80 mm', 0, 0, 2.10, 4.50, 15, 'A-05', 60],
  ['Enveloppes C5 auto-adhésives (x500)', 0, 0, 11.00, 18.90, 5, 'A-06', 9],
  ['Souris sans fil', 1, 1, 9.90, 19.90, 10, 'B-01', 26],
  ['Clavier AZERTY filaire', 1, 1, 12.50, 24.90, 8, 'B-02', 14],
  ['Écran 24" Full HD', 1, 1, 89.00, 149.00, 4, 'B-03', 7],
  ['Câble HDMI 2 m', 1, 1, 3.20, 9.90, 12, 'B-04', 41],
  ['Hub USB-C 7 ports', 1, 1, 18.00, 34.90, 6, 'B-05', 5],
  ['Casque audio avec micro', 1, 1, 22.00, 44.90, 5, 'B-06', 11],
  ['Webcam Full HD', 1, 1, 25.00, 49.90, 4, 'B-07', 0],
  ['Chaise de bureau ergonomique', 2, 2, 95.00, 189.00, 2, 'C-01', 6],
  ['Bureau réglable 140×70 cm', 2, 2, 160.00, 329.00, 2, 'C-02', 3],
  ['Caisson 3 tiroirs à roulettes', 2, 2, 55.00, 109.00, 2, 'C-03', 4],
  ['Lampe de bureau LED', 2, 2, 14.00, 29.90, 5, 'C-04', 12],
  ['Cartouche encre noire XL', 3, 1, 16.00, 29.90, 10, 'D-01', 8],
  ['Cartouche encre couleur XL', 3, 1, 19.00, 34.90, 10, 'D-02', 22],
  ['Toner laser noir', 3, 1, 42.00, 79.00, 4, 'D-03', 6],
  ['Piles AA (pack de 24)', 3, 0, 7.50, 13.90, 8, 'D-04', 30],
  ['Piles AAA (pack de 24)', 3, 0, 7.20, 13.50, 8, 'D-05', 0],
  ['Gel hydroalcoolique 500 ml', 4, 3, 2.80, 5.50, 12, 'E-01', 48],
  ['Essuie-tout (lot de 6 rouleaux)', 4, 3, 3.40, 6.90, 10, 'E-02', 27],
  ['Savon mains recharge 1 L', 4, 3, 3.10, 6.50, 8, 'E-03', 16],
  ['Sacs poubelle 50 L (x100)', 4, 3, 6.90, 12.90, 6, 'E-04', 10],
  ['Spray nettoyant multi-surfaces', 4, 3, 2.20, 4.90, 10, 'E-05', 3],
  ['Café en grains 1 kg', 4, 0, 9.50, 16.90, 6, 'E-06', 21],
];

const IN_REASONS = ['Achat fournisseur', 'Retour client', 'Production'];
const OUT_REASONS = ['Vente', 'Vente', 'Vente', 'Casse', 'Usage interne'];

const DAY_MS = 86400000;
const now = Date.now();
const rand = (n) => Math.floor(Math.random() * n);

function isoDaysAgo(days, hourJitter = true) {
  const t = now - days * DAY_MS + (hourJitter ? rand(10 * 3600000) - 5 * 3600000 : 0);
  return new Date(Math.min(t, now)).toISOString();
}

transaction(db, () => {
  if (FORCE) {
    db.exec('DELETE FROM movements; DELETE FROM products; DELETE FROM categories; DELETE FROM suppliers;');
  }

  const catIds = CATEGORIES.map(([name, description]) =>
    db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)').run(name, description).lastInsertRowid);

  const supIds = SUPPLIERS.map(([name, contact, email, phone, address]) =>
    db.prepare(`INSERT INTO suppliers (name, contact_name, email, phone, address)
                VALUES (?, ?, ?, ?, ?)`).run(name, contact, email, phone, address).lastInsertRowid);

  let skuCounter = 1;
  let movementCount = 0;

  for (const [name, catIdx, supIdx, purchase, sale, minQty, location, target] of PRODUCTS) {
    const sku = `PRD-${String(skuCounter++).padStart(4, '0')}`;
    const createdAt = isoDaysAgo(45 + rand(20));
    const productId = db.prepare(`
      INSERT INTO products (sku, name, category_id, supplier_id, purchase_price,
        sale_price, quantity, min_quantity, location, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(sku, name, catIds[catIdx], supIds[supIdx], purchase, sale, minQty,
      location, createdAt, createdAt).lastInsertRowid;

    // Historique chronologique : stock initial puis mouvements aléatoires,
    // en visant approximativement le stock cible final. Les horodatages sont
    // générés triés pour que la chaîne « stock après » reste cohérente.
    const initial = Math.max(target + rand(30), minQty * 2, 10);
    applyMovement(db, {
      productId, type: 'IN', quantity: initial,
      reason: 'Stock initial',
      createdAt: new Date(now - 44 * DAY_MS - rand(DAY_MS)).toISOString(),
    });
    movementCount++;

    const steps = 4 + rand(8);
    const times = Array.from({ length: steps },
      () => now - DAY_MS - rand(41 * DAY_MS)).sort((a, b) => a - b);

    let current = initial;
    for (let s = 0; s < steps; s++) {
      const createdAt = new Date(times[s]).toISOString();
      const wantMore = current > target;
      const isOut = wantMore ? Math.random() < 0.8 : Math.random() < 0.3;
      if (isOut && current > 0) {
        const gap = Math.max(1, current - target);
        const qty = Math.min(current, 1 + rand(Math.min(gap + 3, Math.max(2, Math.ceil(initial / 3)))));
        applyMovement(db, {
          productId, type: 'OUT', quantity: qty,
          reason: OUT_REASONS[rand(OUT_REASONS.length)], createdAt,
        });
        current -= qty;
      } else {
        const qty = 1 + rand(Math.max(3, Math.ceil(target / 4)));
        applyMovement(db, {
          productId, type: 'IN', quantity: qty,
          reason: IN_REASONS[rand(IN_REASONS.length)], createdAt,
        });
        current += qty;
      }
      movementCount++;
    }

    // Dernier ajustement (aujourd'hui) pour atteindre exactement le stock cible.
    if (current !== target) {
      applyMovement(db, {
        productId, type: 'ADJUST', quantity: target,
        reason: 'Inventaire',
        createdAt: new Date(now - rand(10 * 3600000)).toISOString(),
      });
      movementCount++;
    }
  }

  console.log(`✅ Données de démonstration chargées dans ${DB_PATH} :`);
  console.log(`   ${CATEGORIES.length} catégories, ${SUPPLIERS.length} fournisseurs,`);
  console.log(`   ${PRODUCTS.length} produits, ${movementCount} mouvements.`);
});

db.close();
