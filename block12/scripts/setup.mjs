import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const envFile = new URL('../.env', import.meta.url);
const template = new URL('../.env.example', import.meta.url);
const runtime = new URL('../.runtime/', import.meta.url);
const key = () => randomBytes(32).toString('hex');

const source = readFileSync(existsSync(envFile) ? envFile : template, 'utf8');
const settings = source
  .replace(/^SESSION_SECRET=REPLACE\r?$/m, `SESSION_SECRET=${key()}`)
  .replace(/^S3_ACCESS_KEY=REPLACE\r?$/m, `S3_ACCESS_KEY=block12-${randomBytes(10).toString('hex')}`)
  .replace(/^S3_SECRET_KEY=REPLACE\r?$/m, `S3_SECRET_KEY=${key()}`);
const env = parseEnv(settings);
if (!env.S3_BUCKET || !env.S3_ACCESS_KEY || !env.S3_SECRET_KEY) {
  throw new Error('Điền S3_BUCKET, S3_ACCESS_KEY và S3_SECRET_KEY trong .env.');
}
if (!existsSync(envFile) || settings !== source) writeFileSync(envFile, settings, { mode: 0o600 });
mkdirSync(runtime, { recursive: true, mode: 0o700 });
writeFileSync(new URL('s3.json', runtime), JSON.stringify({
  identities: [{
    name: 'block12',
    credentials: [{ accessKey: env.S3_ACCESS_KEY, secretKey: env.S3_SECRET_KEY }],
    actions: ['Admin', 'Read', 'Write', 'List'].map(action => `${action}:${env.S3_BUCKET}`),
  }],
}, null, 2), { mode: 0o600 });
console.log('Đã chuẩn bị .env và cấu hình SeaweedFS. Điền URL Supabase của Block12 trước khi chạy migration.');
