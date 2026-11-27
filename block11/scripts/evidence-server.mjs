// Isolated capture harness. Application routes, Sharp, PostgreSQL and S3 are real.
// Fault injection is controlled by the parent process over IPC, never HTTP.
import pg from 'pg';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import {HeadObjectCommand} from '@aws-sdk/client-s3';
import {loadConfig} from '../api/src/config.ts';
import {createDatabase, PrismaRepository} from '../api/src/repository.ts';
import {S3Storage} from '../api/src/storage.ts';
import {createApp} from '../api/src/app.ts';

const config = loadConfig();
if (!/^block11_test_[a-f0-9]+$/.test(config.schema) || !process.send) throw new Error('Capture harness requires its own test schema and IPC.');
const db = createDatabase(config.url), pool = new pg.Pool({connectionString: config.url, max: 3});
const Store = connectPgSimple(session);
const store = new Store({pool, schemaName: config.schema, tableName: 'sessions', createTableIfMissing: false, pruneSessionInterval: false});
let failPublish = false, failDelete = false;
class CaptureRepository extends PrismaRepository {
  async publish(...args) {
    if (failPublish) throw new Error('Injected DB publish failure after real S3 PUTs');
    return super.publish(...args);
  }
}
class CaptureStorage extends S3Storage {
  async put(key, data) {
    await super.put(key, data);
    const head = await this.client.send(new HeadObjectCommand({Bucket: config.s3.bucket, Key: key}));
    process.send({event: 'object', action: 'PUT+HEAD', key, bytes: head.ContentLength, status: head.$metadata.httpStatusCode});
  }
  async delete(key) {
    if (failDelete) throw new Error('Injected S3 delete outage');
    await super.delete(key);
    process.send({event: 'object', action: 'DELETE', key});
  }
}
const storage = new CaptureStorage(config.s3);
await storage.init();
const {app, service} = createApp({config, repo: new CaptureRepository(db), storage, sessionStore: store});
await db.$connect();
const server = app.listen(config.port, '127.0.0.1', () => process.send({event: 'ready', pid: process.pid}));
// Same startup recovery as the normal server, including lease checks.
await service.cleanup();
process.on('message', async message => {
  try {
    if (message.command === 'faults') {failPublish = !!message.publish; failDelete = !!message.delete;}
    if (message.command === 'cleanup-due') {
      // Explicitly advance only this isolated schema's retry schedule for capture.
      await db.storageOperation.updateMany({data: {leaseUntil: new Date(0)}});
      await service.cleanup();
    }
    process.send({event: 'reply', id: message.id});
  } catch {process.send({event: 'reply', id: message.id, error: 'Capture control failed'});}
});
let stopping = false;
process.once('SIGTERM', () => {
  if (stopping) return; stopping = true;
  server.close(async () => {store.close(); storage.close(); await db.$disconnect(); await pool.end(); process.exit(0);});
  setTimeout(() => process.exit(1), 10000).unref();
});
