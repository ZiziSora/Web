import {existsSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
function parse(text) {return Object.fromEntries(text.split(/\r?\n/).filter(l => /^[A-Z0-9_]+=/.test(l)).map(l => {const i=l.indexOf('='); return [l.slice(0,i),l.slice(i+1).replace(/^(['"])(.*)\1$/, '$2')];}));}
const target = resolve(root,'.env');
if (!existsSync(target)) {
  const source = resolve(root,'../block10/api/.env');
  const value = process.env.DATABASE_URL || (existsSync(source) ? parse(readFileSync(source,'utf8')).DATABASE_URL : '');
  if (!value) throw new Error('Chưa có DATABASE_URL. Tạo .env từ .env.example và điền kết nối PostgreSQL, rồi chạy lại.');
  const url = new URL(value);
  url.searchParams.set('schema','block11');
  const content = readFileSync(resolve(root,'.env.example'),'utf8')
    .replace(/^DATABASE_URL=.*$/m,`DATABASE_URL=${url}`)
    .replace(/^SESSION_SECRET=.*$/m,`SESSION_SECRET=${randomBytes(40).toString('hex')}`)
    .replace(/^S3_ACCESS_KEY=.*$/m,`S3_ACCESS_KEY=luma-${randomBytes(10).toString('hex')}`)
    .replace(/^S3_SECRET_KEY=.*$/m,`S3_SECRET_KEY=${randomBytes(32).toString('hex')}`);
  writeFileSync(target,content,{mode:0o600,flag:'wx'});
}
const env = parse(readFileSync(target,'utf8'));
for (const key of ['S3_ACCESS_KEY','S3_SECRET_KEY','S3_BUCKET']) if (!env[key] || /REPLACE/.test(env[key])) throw new Error(`Cần điền ${key} trong .env.`);
mkdirSync(resolve(root,'.runtime'),{recursive:true,mode:0o700});
const bucket=env.S3_BUCKET;
writeFileSync(resolve(root,'.runtime/s3.json'),JSON.stringify({identities:[{name:'luma',credentials:[{accessKey:env.S3_ACCESS_KEY,secretKey:env.S3_SECRET_KEY}],actions:[`Admin:${bucket}`,`Read:${bucket}`,`Write:${bucket}`,`List:${bucket}`,`Tagging:${bucket}`]}]},null,2),{mode:0o600});
console.info('Đã chuẩn bị cấu hình riêng block11 và S3 credentials. Không thay đổi block10; không in secret.');
