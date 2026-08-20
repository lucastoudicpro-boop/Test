import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createRouter } from './router.js';
import { sendJson } from './http.js';
import { registerProducts } from './routes/products.js';
import { registerCategories } from './routes/categories.js';
import { registerSuppliers } from './routes/suppliers.js';
import { registerMovements } from './routes/movements.js';
import { registerDashboard } from './routes/dashboard.js';
import { registerData } from './routes/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res, pathname) {
  let relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  try {
    relative = decodeURIComponent(relative);
  } catch {
    res.writeHead(400).end('Requête invalide');
    return;
  }
  const filePath = path.resolve(PUBLIC_DIR, relative);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(404).end('Introuvable');
    return;
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    // SPA : toute route inconnue hors /api renvoie l'application.
    const index = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(index)) {
      const html = fs.readFileSync(index);
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
      res.end(html);
    } else {
      res.writeHead(404).end('Introuvable');
    }
    return;
  }
  if (stat.isDirectory()) {
    res.writeHead(404).end('Introuvable');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const data = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'no-cache',
  });
  res.end(data);
}

export function createApp({ dbPath = 'data/stock.db' } = {}) {
  const db = openDb(dbPath);
  const router = createRouter();
  registerDashboard(router, db);
  registerProducts(router, db);
  registerCategories(router, db);
  registerSuppliers(router, db);
  registerMovements(router, db);
  registerData(router, db);

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');

    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400).end('Requête invalide');
      return;
    }

    if (url.pathname.startsWith('/api/') || url.pathname === '/api') {
      const handled = await router.handle(req, res, url);
      if (!handled) sendJson(res, 404, { error: 'Route API introuvable.' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end('Méthode non autorisée');
      return;
    }
    serveStatic(req, res, url.pathname);
  });

  server.db = db;
  return server;
}
