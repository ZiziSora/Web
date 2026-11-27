import {test} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {request as httpRequest} from 'node:http';
import {once} from 'node:events';
import {fixture} from './fixtures.js';
import {ImageProcessor} from '../src/images.js';
import {PhotoService} from '../src/lifecycle.js';
const origin='http://localhost:5181';
const photo = () => sharp({create:{width:1000,height:650,channels:4,background:{r:50,g:130,b:100,alpha:0.5}}}).png().toBuffer();
async function member(f: ReturnType<typeof fixture>, email=`${randomUUID()}@example.com`) {
  const agent=request.agent(f.app), bootstrap=await agent.get('/api/auth/session');
  const response=await agent.post('/api/auth/register').set('Origin',origin).set('X-CSRF-Token',bootstrap.body.data.csrfToken).send({displayName:'Người chụp',email,password:'a-long-password-123'}).expect(201);
  return {agent,csrf:response.body.data.csrfToken,user:response.body.data.user,cookie:(response.headers['set-cookie'] as unknown as string[]).map(c=>c.split(';')[0]).join('; ')};
}
function batch(m: Awaited<ReturnType<typeof member>>, files: {name:string;data:Buffer}[]) {
  let req=m.agent.post('/api/photos').set('Origin',origin).set('X-CSRF-Token',m.csrf).field('metadata',JSON.stringify(files.map(()=>({title:'Một ngày xanh',alt:'Cây xanh bên hồ'}))));
  for(const f of files)req=req.attach('photos',f.data,f.name);
  return req;
}
test('session rotation, password hashing, logout and CSRF',async()=>{
  const f=fixture(),m=await member(f);
  assert.match([...f.repo.users.values()][0].passwordHash,/^\$argon2id\$/);
  assert.equal((await m.agent.get('/api/auth/session')).body.data.user.id,m.user.id);
  await m.agent.post('/api/auth/logout').set('Origin',origin).expect(403);
  await m.agent.post('/api/auth/logout').set('Origin',origin).set('X-CSRF-Token',m.csrf).expect(200);
  await m.agent.get('/api/me/photos').expect(401);
  const bootstrap=await m.agent.get('/api/auth/session');
  const login=await m.agent.post('/api/auth/login').set('Origin',origin).set('X-CSRF-Token',bootstrap.body.data.csrfToken).send({email:m.user.email,password:'a-long-password-123'}).expect(200);
  assert.notEqual(login.body.data.csrfToken,m.csrf);
  assert.equal('passwordHash' in login.body.data.user,false);
});
test('guest cannot upload; email is private in public gallery',async()=>{
  const f=fixture();await request(f.app).post('/api/photos').expect(403);
  const m=await member(f);await batch(m,[{name:'a.png',data:await photo()}]).expect(200);
  const list=(await request(f.app).get('/api/photos').expect(200)).body.data;
  assert.equal(list.total,1);assert.deepEqual(Object.keys(list.photos[0].owner).sort(),['displayName','id']);
});
test('one request accepts five independent photos and returns per-file results',async()=>{
  const f=fixture(),m=await member(f),data=await photo();
  const result=await batch(m,Array.from({length:5},(_,i)=>({name:`${i}.png`,data}))).expect(200);
  assert.equal(result.body.data.results.length,5);assert.ok(result.body.data.results.every((r:{ok:boolean})=>r.ok));
  assert.equal(f.repo.photos.size,5);assert.equal(f.storage.objects.size,15);
});
test('valid JPEG/PNG survive mixed fake and truncated files',async()=>{
  const f=fixture(),m=await member(f),png=await photo(),jpeg=await sharp(png).jpeg().toBuffer();
  const result=await batch(m,[{name:'a.png',data:png},{name:'b.jpg',data:jpeg},{name:'fake.jpg',data:Buffer.from('not an image')},{name:'cut.png',data:png.subarray(0,-5)},{name:'cut.jpg',data:jpeg.subarray(0,-2)}]).expect(200);
  assert.deepEqual(result.body.data.results.map((r:{ok:boolean})=>r.ok),[true,true,false,false,false]);
  assert.equal(f.repo.photos.size,2);assert.equal(f.repo.operations.size,0);
});
test('zero/six files and malformed metadata publish nothing',async()=>{
  const f=fixture(),m=await member(f),data=await photo();
  await batch(m,[]).expect(400);
  await batch(m,Array.from({length:6},()=>({name:'a.png',data}))).expect(400);
  await m.agent.post('/api/photos').set('Origin',origin).set('X-CSRF-Token',m.csrf).field('metadata','oops').attach('photos',data,'a.png').expect(400);
  assert.equal(f.repo.photos.size,0);assert.equal(f.storage.objects.size,0);
});
test('oversized files preserve valid siblings and original indexes, including duplicate filenames',async()=>{
  const data=await photo(),oversized=Buffer.alloc(data.length+128*1024);
  for(const position of [0,1,2]) {
    const f=fixture({maxFileBytes:data.length}),m=await member(f);
    const files=Array.from({length:3},(_,i)=>({name:'same.png',data:i===position?oversized:data}));
    const result=await batch(m,files).expect(200);
    assert.deepEqual(result.body.data.results.map((r:{index:number;name:string;ok:boolean;error?:{code:string}})=>({index:r.index,name:r.name,ok:r.ok,code:r.error?.code})),
      files.map((file,i)=>({index:i,name:file.name,ok:i!==position,code:i===position?'FILE_TOO_LARGE':undefined})));
    assert.equal(f.repo.photos.size,2);assert.equal(f.storage.objects.size,6);assert.equal(f.repo.operations.size,0);
  }
});
test('file byte limit is inclusive and five oversized files return five errors without storage writes',async()=>{
  const data=await photo(),f=fixture({maxFileBytes:data.length}),m=await member(f);
  const result=await batch(m,[{name:'exact.png',data},{name:'one-byte-over.png',data:Buffer.concat([data,Buffer.from([0])])}]).expect(200);
  assert.equal(result.body.data.results[0].ok,true);
  assert.equal(result.body.data.results[1].error.code,'FILE_TOO_LARGE');
  assert.equal(f.repo.photos.size,1);
  const rejected=fixture({maxFileBytes:100}),other=await member(rejected);
  const errors=await batch(other,Array.from({length:5},()=>({name:'big.png',data}))).expect(200);
  assert.deepEqual(errors.body.data.results.map((r:{error:{code:string}})=>r.error.code),Array(5).fill('FILE_TOO_LARGE'));
  assert.equal(rejected.repo.photos.size,0);assert.equal(rejected.repo.operations.size,0);assert.equal(rejected.storage.puts,0);
});
test('malformed multipart after valid and oversized files rejects the whole batch without publishing',async()=>{
  const data=await photo(),f=fixture({maxFileBytes:data.length}),m=await member(f),boundary='broken-boundary';
  const body=Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n${JSON.stringify([{alt:'First'},{alt:'Second'}])}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="photos"; filename="ok.png"\r\nContent-Type: image/png\r\n\r\n`),data,
    Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="photos"; filename="big.png"\r\nContent-Type: image/png\r\n\r\n`),Buffer.alloc(data.length+128*1024)
  ]);
  await m.agent.post('/api/photos').set('Origin',origin).set('X-CSRF-Token',m.csrf)
    .set('Content-Type',`multipart/form-data; boundary=${boundary}`).send(body).expect(400);
  assert.equal(f.repo.photos.size,0);assert.equal(f.repo.operations.size,0);assert.equal(f.storage.puts,0);
  const next=await batch(m,[{name:'ok.png',data}]).expect(200);assert.equal(next.body.data.results[0].ok,true);
});
test('total body limit rejects upload without writing storage',async()=>{
  const f=fixture({maxRequestBytes:1000}),m=await member(f);
  await batch(m,[{name:'a.png',data:await photo()}]).expect(413);
  assert.equal(f.storage.puts,0);
});
test('actual byte limit also rejects chunked requests without Content-Length',async()=>{
  const f=fixture({maxRequestBytes:1000}),m=await member(f),server=f.app.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const body=Buffer.from(`--test-boundary\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n[{"title":"test","alt":"test"}]\r\n--test-boundary\r\nContent-Disposition: form-data; name="photos"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n${'x'.repeat(2000)}\r\n--test-boundary--\r\n`);
    const response=await new Promise<{status:number;body:string}>((resolve,reject)=>{
      const req=httpRequest({hostname:'127.0.0.1',port:address.port,path:'/api/photos',method:'POST',headers:{Origin:origin,Cookie:m.cookie,'X-CSRF-Token':m.csrf,'Content-Type':'multipart/form-data; boundary=test-boundary','Transfer-Encoding':'chunked'}},res=>{let data='';res.on('data',c=>data+=c);res.on('end',()=>resolve({status:res.statusCode!,body:data}));});
      req.on('error',reject);req.end(body);
    });
    assert.equal(response.status,413);assert.equal(JSON.parse(response.body).error.code,'REQUEST_TOO_LARGE');assert.equal(f.storage.puts,0);
    await m.agent.get('/api/me/photos').expect(200);
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
test('pixel limit rejects only that image; no upscaling or duplicate widths',async()=>{
  const f=fixture({maxPixels:10000}),m=await member(f);
  const tiny=await sharp({create:{width:80,height:50,channels:3,background:'#124034'}}).png().toBuffer();
  const result=await batch(m,[{name:'large.png',data:await photo()},{name:'tiny.png',data:tiny}]).expect(200);
  assert.equal(result.body.data.results[0].error.code,'PIXEL_LIMIT');assert.equal(result.body.data.results[1].ok,true);
  assert.equal(f.storage.objects.size,1);assert.equal([...f.repo.photos.values()][0].variants[0].width,80);
});
test('orientation normalized, EXIF/GPS removed, alpha preserved',async()=>{
  const processor=new ImageProcessor(40_000_000,[320,960,1600]);
  const source=await sharp({create:{width:100,height:60,channels:3,background:'#657887'}}).withMetadata({orientation:6}).withExifMerge({IFD0:{Artist:'Private photographer'},IFD3:{GPSLatitudeRef:'N',GPSLatitude:'10/1 0/1 0/1',GPSLongitudeRef:'E',GPSLongitude:'106/1 0/1 0/1'}}).jpeg().toBuffer();
  assert.equal((await sharp(source).metadata()).orientation,6);
  const result=await processor.process(source);assert.equal(result.width,60);assert.equal(result.height,100);
  const meta=await sharp(result.variants[0].data).metadata();assert.equal(meta.exif,undefined);assert.equal(meta.orientation,undefined);assert.equal(meta.width,60);assert.equal(meta.height,100);
  const alpha=await processor.process(await photo());assert.equal((await sharp(alpha.variants[0].data).metadata()).hasAlpha,true);
});
test('media has content type, cache/ETag and validates visibility before 304',async()=>{
  const f=fixture(),m=await member(f),result=await batch(m,[{name:'a.png',data:await photo()}]);
  const id=result.body.data.results[0].photoId,url=`/media/${id}/320.webp`;
  const media=await request(f.app).get(url).expect(200);assert.match(media.headers['content-type'],/image\/webp/);assert.match(media.headers['cache-control'],/must-revalidate/);
  await request(f.app).get(url).set('If-None-Match',media.headers.etag).expect(304);
  f.storage.failDelete=true;
  await m.agent.delete(`/api/photos/${id}`).set('Origin',origin).set('X-CSRF-Token',m.csrf).expect(202);
  await request(f.app).get(url).set('If-None-Match',media.headers.etag).expect(404);
  assert.equal((await request(f.app).get('/api/photos')).body.data.total,0);
  f.storage.failDelete=false;for(const op of f.repo.operations.values())op.leaseUntil=new Date(0);
  await f.service.cleanup();assert.equal(f.storage.objects.size,0);assert.equal(f.repo.photos.size,0);
});
test('only owner can update or delete a photo',async()=>{
  const f=fixture(),a=await member(f),b=await member(f),result=await batch(a,[{name:'a.png',data:await photo()}]),id=result.body.data.results[0].photoId;
  await b.agent.patch(`/api/photos/${id}`).set('Origin',origin).set('X-CSRF-Token',b.csrf).send({title:'changed',alt:'changed'}).expect(403);
  await b.agent.delete(`/api/photos/${id}`).set('Origin',origin).set('X-CSRF-Token',b.csrf).expect(403);
  await a.agent.patch(`/api/photos/${id}`).set('Origin',origin).set('X-CSRF-Token',a.csrf).send({title:'changed',alt:'changed'}).expect(200);
});
test('S3 partial failure compensates every planned key',async()=>{
  const f=fixture(),m=await member(f);f.storage.failPutAt=2;
  const r=await batch(m,[{name:'a.png',data:await photo()}]);assert.equal(r.body.data.results[0].ok,false);assert.equal(f.storage.objects.size,0);assert.equal(f.repo.photos.size,0);assert.equal(f.repo.operations.size,0);
});
test('DB failure after S3 writes cleans objects; lost commit acknowledgment preserves published photo',async()=>{
  const f=fixture(),m=await member(f);f.repo.failPublish=true;
  await batch(m,[{name:'a.png',data:await photo()}]);assert.equal(f.storage.objects.size,0);assert.equal(f.repo.photos.size,0);
  f.repo.failPublish=false;f.repo.loseCommitAcknowledgment=true;
  await batch(m,[{name:'a.png',data:await photo()}]);assert.equal(f.storage.objects.size,3);assert.equal(f.repo.photos.size,1);assert.equal(f.repo.operations.size,0);
});
test('restart worker recovers stale uploads without touching active lease',async()=>{
  const f=fixture(),id=randomUUID(),key=`photos/${id}/320.webp`;
  f.storage.objects.set(key,Buffer.from('partial'));
  await f.repo.createOperation({id:randomUUID(),kind:'upload',photoId:id,keys:[key],leaseOwner:'old-process',leaseUntil:new Date(Date.now()+10000),attempts:0,createdAt:new Date()});
  const restarted=new PhotoService(f.repo,f.storage,new ImageProcessor(40_000_000,[320]),f.config);
  assert.equal((await restarted.cleanup()).cleaned,0);
  for(const op of f.repo.operations.values())op.leaseUntil=new Date(0);
  assert.equal((await restarted.cleanup()).cleaned,1);assert.equal(f.storage.objects.size,0);
});
