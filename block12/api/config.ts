import 'dotenv/config';
import { databaseUrl } from './database-url.js';

function required(name: string) {
  const value = process.env[name];
  if (!value || value === 'REPLACE') throw new Error(`Cần đặt ${name} trong .env.`);
  return value;
}

export function config() {
  const sessionSecret = required('SESSION_SECRET');
  if (sessionSecret.length < 32) throw new Error('SESSION_SECRET cần ít nhất 32 ký tự.');
  return {
    databaseUrl: databaseUrl(required('DATABASE_URL')),
    sessionSecret,
    port: Number(process.env.PORT || 3012),
    origin: new URL(process.env.WEB_ORIGIN || 'http://127.0.0.1:5182').origin,
    s3: {
      endpoint: process.env.S3_ENDPOINT || 'http://127.0.0.1:8334',
      bucket: process.env.S3_BUCKET || 'block12-chat',
      accessKeyId: required('S3_ACCESS_KEY'),
      secretAccessKey: required('S3_SECRET_KEY'),
    },
  };
}
