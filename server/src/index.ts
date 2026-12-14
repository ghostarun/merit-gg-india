import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeritDatabase } from './db/database.js';
import { createApp } from './app.js';
import { sseHub } from './services/sseHub.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const parentDir = path.resolve(__dirname, '..');
const serverRoot = path.basename(parentDir) === 'dist' ? path.resolve(parentDir, '..') : parentDir;
const projectRoot = path.resolve(serverRoot, '..');
const defaultDbPath = path.join(serverRoot, 'data', 'merit-gg.sqlite');
const clientDistDir = path.join(projectRoot, 'client', 'dist');

const PORT = Number(process.env.PORT ?? 4248);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_PATH = process.env.MERIT_DB_PATH ?? defaultDbPath;

const db = new MeritDatabase(DB_PATH);
const app = createApp(db, clientDistDir);

const heartbeatTimer = setInterval(() => {
  sseHub.heartbeat();
}, 25_000);

const server = app.listen(PORT, HOST, () => {
  console.log(`[MERIT.GG INDIA] Server listening on http://${HOST}:${PORT}`);
  console.log(`[MERIT.GG INDIA] SQLite WAL DB: ${DB_PATH}`);
});

function shutdown() {
  clearInterval(heartbeatTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
