import { sendJson } from '../http.js';

export function registerDashboard(router, db) {
  router.get('/api/dashboard', (req, res) => {
    const totals = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM products) AS product_count,
        (SELECT COUNT(*) FROM categories) AS category_count,
        (SELECT COUNT(*) FROM suppliers) AS supplier_count,
        (SELECT COALESCE(SUM(quantity), 0) FROM products) AS stock_units,
        (SELECT ROUND(COALESCE(SUM(quantity * purchase_price), 0), 2) FROM products) AS stock_value_purchase,
        (SELECT ROUND(COALESCE(SUM(quantity * sale_price), 0), 2) FROM products) AS stock_value_sale,
        (SELECT COUNT(*) FROM products WHERE quantity = 0) AS out_count,
        (SELECT COUNT(*) FROM products
           WHERE quantity > 0 AND min_quantity > 0 AND quantity <= min_quantity) AS low_count,
        (SELECT COUNT(*) FROM movements
           WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')) AS movements_7d
    `).get();

    const lowStock = db.prepare(`
      SELECT p.id, p.sku, p.name, p.quantity, p.min_quantity,
             c.name AS category_name,
             CASE WHEN p.quantity = 0 THEN 'out' ELSE 'low' END AS stock_status
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.quantity = 0 OR (p.min_quantity > 0 AND p.quantity <= p.min_quantity)
      ORDER BY (p.quantity - p.min_quantity) ASC, p.name COLLATE NOCASE
      LIMIT 8
    `).all();

    const recentMovements = db.prepare(`
      SELECT m.id, m.type, m.quantity, m.delta, m.stock_after, m.reason, m.created_at,
             p.name AS product_name, p.sku AS product_sku
      FROM movements m JOIN products p ON p.id = m.product_id
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT 8
    `).all();

    const topValue = db.prepare(`
      SELECT id, sku, name, quantity,
             ROUND(quantity * purchase_price, 2) AS stock_value
      FROM products
      WHERE quantity > 0
      ORDER BY quantity * purchase_price DESC
      LIMIT 5
    `).all();

    // Mouvements des 30 derniers jours (jours UTC), zéros inclus.
    const raw = db.prepare(`
      SELECT date(created_at) AS day,
             COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0) AS in_units,
             COALESCE(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END), 0) AS out_units
      FROM movements
      WHERE created_at >= strftime('%Y-%m-%dT00:00:00Z','now','-29 days')
      GROUP BY date(created_at)
    `).all();
    const byDay = new Map(raw.map((r) => [r.day, r]));
    const chart = [];
    const today = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400000);
      const day = d.toISOString().slice(0, 10);
      const row = byDay.get(day);
      chart.push({
        day,
        in_units: row ? row.in_units : 0,
        out_units: row ? row.out_units : 0,
      });
    }

    sendJson(res, 200, {
      totals,
      low_stock: lowStock,
      recent_movements: recentMovements,
      top_value: topValue,
      chart,
    });
  });
}
