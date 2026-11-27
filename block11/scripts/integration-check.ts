import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import pg from 'pg';
import request from 'supertest';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import sharp from 'sharp';
import {loadConfig} from '../api/src/config.js';
import {createDatabase,PrismaRepository} from '../api/src/repository.js';
import {S3Storage} from '../api/src/storage.js';
import {createApp} from '../api/src/app.js';
import {PhotoService} from '../api/src/lifecycle.js';
import {ImageProcessor} from '../api/src/images.js';

const root=fileURLToPath(new URL('../',import.meta.url));
dotenv.config({path:resolve(root,'.env'),quiet:true});
const explicit=process.env.GALLERY_TEST_DATABASE_URL || (process.argv.includes('--configured-db') ? process.env.DATABASE_URL : '');
if(!explicit)throw new Error('Cần GALLERY_TEST_DATABASE_URL hoặc --configured-db để cho phép tạo/xóa schema test riêng.');
const schema=`block11_test_${randomUUID().replaceAll('-','').slice(0,12)}`,testUrl=new URL(explicit);testUrl.searchParams.set('schema',schema);
const config=loadConfig({...process.env,DATABASE_URL:testUrl.toString()});
const pool=new pg.Pool({connectionString:testUrl.toString(),max:3,connectionTimeoutMillis:15000});
const storage=new S3Storage(config.s3),keys=new Set<string>();
let db=createDatabase(config.url);
const stores:InstanceType<ReturnType<typeof connectPgSimple>>[]=[];
const Store=connectPgSimple(session);
const makeStore=()=>{const s=new Store({pool,schemaName:schema,tableName:'sessions',pruneSessionInterval:false,createTableIfMissing:false});stores.push(s);return s;};
const report:Record<string,unknown>={schema,passed:false,checks:[]};
try{
  await pool.query(`CREATE SCHEMA "${schema}"`);
  const connection=await pool.connect();
  try{await connection.query(`SET search_path TO "${schema}"`);await connection.query(await readFile(resolve(root,'api/prisma/migrations/202611270001_gallery/migration.sql'),'utf8'));}finally{connection.release();}
  await storage.init();
  const repo=new PrismaRepository(db),first=createApp({config,repo,storage,sessionStore:makeStore(),disableRateLimit:true});
  const agent=request.agent(first.app),bootstrap=await agent.get('/api/auth/session').expect(200);
  const register=await agent.post('/api/auth/register').set('Origin',config.origin).set('X-CSRF-Token',bootstrap.body.data.csrfToken).send({email:`${schema}@example.com`,displayName:'Integration Photographer',password:'integration-password-123'}).expect(201);
  const csrf=register.body.data.csrfToken,cookie=(register.headers['set-cookie'] as unknown as string[]).map(c=>c.split(';')[0]).join('; '),userId=register.body.data.user.id;
  const png=await sharp({create:{width:1200,height:800,channels:4,background:{r:56,g:125,b:90,alpha:0.4}}}).png().toBuffer();
  const jpeg=await sharp(png).withMetadata({orientation:6}).jpeg().toBuffer();
  const result=await agent.post('/api/photos').set('Origin',config.origin).set('X-CSRF-Token',csrf)
    .field('metadata',JSON.stringify([{title:'JPEG orientation',alt:'Rotated test image'},{title:'PNG transparency',alt:'Transparent green image'},{title:'Fake',alt:'Not really an image'}]))
    .attach('photos',jpeg,'orientation.jpg').attach('photos',png,'alpha.png').attach('photos',Buffer.from('text with a jpg extension'),'fake.jpg').expect(200);
  assert.deepEqual(result.body.data.results.map((r:{ok:boolean})=>r.ok),[true,true,false]);
  const rows=await db.photo.findMany({include:{variants:true}});assert.equal(rows.length,2);
  for(const p of rows)for(const v of p.variants)keys.add(v.key);
  assert.equal(await db.photoVariant.count(),5);
  const rotated=rows.find(p=>p.title==='JPEG orientation')!;
  assert.equal(rotated.width,800);assert.equal(rotated.height,1200);
  assert.deepEqual(rotated.variants.map(v=>v.width).sort((a,b)=>a-b),[320,800]);
  const firstPhoto=rows[0],variant=firstPhoto.variants.find(v=>v.width===320)!;
  const mediaUrl=`/media/${firstPhoto.id}/320.webp`;
  const media=await request(first.app).get(mediaUrl).expect(200);assert.match(media.headers['content-type'],/image\/webp/);
  const meta=await sharp(media.body).metadata();assert.equal(meta.exif,undefined);assert.equal(meta.orientation,undefined);
  await request(first.app).get(mediaUrl).set('If-None-Match',media.headers.etag).expect(304);
  const anonymous=await fetch(`${config.s3.endpoint}/${config.s3.bucket}/${variant.key}`);assert.equal(anonymous.status,403);
  if(process.argv.includes('--restart-storage')){
    await promisify(execFile)('docker',['compose','restart','seaweedfs'],{cwd:root,timeout:45000});
    let recovered=false;
    for(let i=0;i<30;i++){try{const stored=await storage.get(variant.key);stored.body.destroy();recovered=true;break;}catch{await delay(1000);}}
    assert.equal(recovered,true,'S3 media must survive a SeaweedFS restart');
    report.storageRestart=true;
  }
  // Recreate both Prisma client and Express app while retaining the PG session store.
  await db.$disconnect();db=createDatabase(config.url);
  const restartedRepo=new PrismaRepository(db),restarted=createApp({config,repo:restartedRepo,storage,sessionStore:makeStore(),disableRateLimit:true});
  const identity=await request(restarted.app).get('/api/auth/session').set('Cookie',cookie).expect(200);assert.equal(identity.body.data.user.id,userId);
  await request(restarted.app).get(mediaUrl).expect(200);
  // Inject a DB publication error, using real S3 writes and real compensation rows.
  class FailPublish extends PrismaRepository {override async publish(){throw new Error('injected DB failure after S3 writes');}}
  const observedKeys:string[]=[];
  const observedStorage={put:async(key:string,data:Buffer)=>{keys.add(key);observedKeys.push(key);await storage.put(key,data);},get:(key:string)=>storage.get(key),delete:(key:string)=>storage.delete(key)};
  const failService=new PhotoService(new FailPublish(db),observedStorage,new ImageProcessor(config.maxPixels,config.widths),config);
  await assert.rejects(failService.upload(userId,png,{title:'Fail',alt:'Failure test'}));
  assert.equal(await db.storageOperation.count(),0);assert.equal(await db.photo.count(),2);
  for(const key of observedKeys)await assert.rejects(storage.get(key));
  // Deletion must hide media immediately, even when storage is unavailable.
  const deleteService=new PhotoService(restartedRepo,{put:(k,b)=>storage.put(k,b),get:k=>storage.get(k),delete:async()=>{throw new Error('injected S3 outage');}},new ImageProcessor(config.maxPixels,config.widths),config);
  await deleteService.remove(firstPhoto.id,userId);
  await request(restarted.app).get(mediaUrl).set('If-None-Match',media.headers.etag).expect(404);
  await db.storageOperation.updateMany({data:{leaseUntil:new Date(0)}});await restarted.service.cleanup();
  assert.equal(await db.photo.count(),1);for(const v of firstPhoto.variants)await assert.rejects(storage.get(v.key));
  // A fresh worker discovers and removes an abandoned upload from the database.
  const orphanId=randomUUID(),orphanKey=`photos/${orphanId}/320.webp`;keys.add(orphanKey);
  await restartedRepo.createOperation({id:randomUUID(),kind:'upload',photoId:orphanId,keys:[orphanKey],leaseOwner:'crashed-process',leaseUntil:new Date(0),attempts:0,createdAt:new Date()});
  await storage.put(orphanKey,png);await restarted.service.cleanup();await assert.rejects(storage.get(orphanKey));
  assert.equal(await db.storageOperation.count(),0);
  Object.assign(report,{passed:true,results:result.body.data.results,photoRows:rows.map(p=>({id:p.id,width:p.width,height:p.height,variants:p.variants.map(v=>({key:v.key,width:v.width,height:v.height,bytes:v.bytes}))})),media:{contentType:media.headers['content-type'],cacheControl:media.headers['cache-control'],etag:media.headers.etag,anonymousS3Status:anonymous.status},checks:['real PostgreSQL + Prisma','real SeaweedFS S3','mixed multipart','variants + private bucket','ETag 304','PG session survives app/client restart','DB save compensation','delete retry + hidden media','restart orphan recovery']});
  console.info('Integration checks passed against real PostgreSQL and SeaweedFS. Test schema and objects will be removed.');
}finally{
  for(const key of keys)await storage.delete(key).catch(()=>{});
  for(const store of stores)store.close();
  await db.$disconnect();
  await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await pool.end();storage.close();
  await mkdir(resolve(root,'artifacts'),{recursive:true});await writeFile(resolve(root,'artifacts/integration-report.json'),JSON.stringify(report,null,2));
}
