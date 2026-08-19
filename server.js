import { createApp } from './src/app.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DB_PATH = process.env.DB_PATH || 'data/stock.db';

const server = createApp({ dbPath: DB_PATH });

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  📦 Gestion de Stock');
  console.log('  ───────────────────');
  console.log(`  Application : http://${HOST}:${PORT}`);
  console.log(`  Base de données : ${DB_PATH}`);
  console.log('');
  console.log('  Astuce : « npm run seed » charge des données de démonstration.');
  console.log('  Arrêt : Ctrl+C');
  console.log('');
});

function shutdown() {
  server.close(() => {
    try { server.db.close(); } catch { /* déjà fermée */ }
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
