import dotenv from 'dotenv';
import { resolve } from 'node:path';
dotenv.config({ path: process.env.GALLERY_ENV_FILE ?? resolve(process.cwd(), '../.env'), quiet: true });

export function databaseConfig(value: string | undefined) {
  if (!value) throw new Error('Thiếu DATABASE_URL. Chạy npm run setup:local hoặc cấu hình .env.');
  const url = new URL(value);
  const schema = url.searchParams.get('schema') ?? 'block11';
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !/^block11(?:_test_[a-f0-9]+)?$/.test(schema))
    throw new Error('Chỉ chấp nhận schema block11 hoặc block11_test_<hex>.');
  url.searchParams.set('schema', schema);
  return { url: url.toString(), schema };
}
function integer(env: NodeJS.ProcessEnv, name: string, fallback: number, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(env[name] ?? fallback);
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new Error(`${name} không hợp lệ.`);
  return n;
}
export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const db = databaseConfig(env.DATABASE_URL);
  const secret = env.SESSION_SECRET ?? '';
  if (Buffer.byteLength(secret) < 32 || /REPLACE|CHANGE_ME/.test(secret)) throw new Error('SESSION_SECRET cần tối thiểu 32 byte ngẫu nhiên.');
  const origin = new URL(env.APP_ORIGIN ?? 'http://localhost:5181');
  const production = env.NODE_ENV === 'production';
  if (!['http:', 'https:'].includes(origin.protocol) || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password || (production && origin.protocol !== 'https:'))
    throw new Error('APP_ORIGIN phải là origin hợp lệ; production yêu cầu HTTPS.');
  const widths = (env.VARIANT_WIDTHS ?? '320,960,1600').split(',').map(Number);
  if (!widths.length || widths.length > 3 || widths.some(w => !Number.isSafeInteger(w) || w < 1 || w > 4096)) throw new Error('VARIANT_WIDTHS cần 1–3 số nguyên từ 1 đến 4096.');
  const endpoint = new URL(env.S3_ENDPOINT ?? 'http://127.0.0.1:8333');
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) throw new Error('S3_ENDPOINT không hợp lệ.');
  for (const key of ['S3_ACCESS_KEY', 'S3_SECRET_KEY']) if (!env[key] || /REPLACE|CHANGE_ME/.test(env[key]!)) throw new Error(`Thiếu ${key}.`);
  const trustProxyHops = Number(env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) throw new Error('TRUST_PROXY_HOPS không hợp lệ.');
  return { ...db, secret, origin: origin.origin, production, trustProxyHops,
    port: integer(env, 'PORT', 3011, 65535), maxFileBytes: integer(env, 'MAX_FILE_BYTES', 10 * 1024 ** 2, 50 * 1024 ** 2),
    maxRequestBytes: integer(env, 'MAX_REQUEST_BYTES', 55 * 1024 ** 2, 260 * 1024 ** 2),
    maxPixels: integer(env, 'MAX_PIXELS', 40_000_000, 100_000_000), widths: [...new Set(widths)].sort((a,b) => a-b),
    maxUploads: integer(env, 'MAX_ACTIVE_UPLOADS', 2, 8), cleanupInterval: integer(env, 'CLEANUP_INTERVAL_MS', 60_000),
    leaseMs: integer(env, 'OPERATION_LEASE_MS', 300_000),
    s3: { endpoint: endpoint.origin, region: env.S3_REGION ?? 'us-east-1', bucket: env.S3_BUCKET ?? 'luma-photos', accessKeyId: env.S3_ACCESS_KEY!, secretAccessKey: env.S3_SECRET_KEY! }
  };
}
export type Config = ReturnType<typeof loadConfig>;
