import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import pg from 'pg';
import {createApp} from './app.js';
import {loadConfig} from './config.js';
import {createDatabase, PrismaRepository} from './repository.js';
import {S3Storage} from './storage.js';

const config = loadConfig();
const db = createDatabase(config.url);
const pool = new pg.Pool({connectionString: config.url, max: 4, connectionTimeoutMillis: 15000});
const Store = connectPgSimple(session);
const store = new Store({pool, schemaName: config.schema, tableName: 'sessions', createTableIfMissing: false, pruneSessionInterval: 900, errorLog: () => console.error('Session store unavailable.')});
const storage = new S3Storage(config.s3);
const {app, service} = createApp({config, repo: new PrismaRepository(db), storage, sessionStore: store});
let cleaning = false;
async function clean() {
  if (cleaning) return;
  cleaning = true;
  try { const result = await service.cleanup(); if (result.cleaned || result.failed) console.info(JSON.stringify({event: 'storage_cleanup', ...result})); }
  catch { console.error(JSON.stringify({event: 'cleanup_unavailable'})); }
  finally {cleaning = false;}
}
await db.$connect();
const server = app.listen(config.port, () => console.info(`Luma API http://localhost:${config.port}`));
const timer = setInterval(() => void clean(), config.cleanupInterval);
timer.unref();
void clean();
async function shutdown() {
  clearInterval(timer);
  server.close(async () => {store.close(); storage.close(); await Promise.all([db.$disconnect(), pool.end()]); process.exit(0);});
  setTimeout(() => process.exit(1), 15000).unref();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
