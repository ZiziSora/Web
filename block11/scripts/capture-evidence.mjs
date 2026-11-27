import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir, copyFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID, randomBytes} from 'node:crypto';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer as httpServer} from 'node:http';
import dotenv from 'dotenv';
import pg from 'pg';
import sharp from 'sharp';
import {S3Client, ListObjectsV2Command, DeleteObjectCommand, HeadObjectCommand} from '@aws-sdk/client-s3';
import {chromium} from 'playwright-core';
import {createServer as viteServer} from 'vite';
import {loadConfig} from '../api/src/config.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({path: resolve(root, '.env'), quiet: true});
if (!process.argv.includes('--configured-db')) throw new Error('Pass --configured-db to authorize a new, disposable test schema on the configured DB.');
const schema = `block11_test_${randomBytes(6).toString('hex')}`;
const dbUrl = new URL(process.env.DATABASE_URL); dbUrl.searchParams.set('schema', schema);
const config = loadConfig({...process.env, DATABASE_URL: dbUrl.href});
const run = new Date().toISOString().replace(/[:.]/g, '-');
const out = resolve(root, 'artifacts/evidence', run);
await mkdir(out, {recursive: true});
const pool = new pg.Pool({connectionString: dbUrl.href, max: 3, connectionTimeoutMillis: 15000});
const s3 = new S3Client({endpoint: config.s3.endpoint, region: config.s3.region, forcePathStyle: true,
  credentials: {accessKeyId: config.s3.accessKeyId, secretAccessKey: config.s3.secretAccessKey}});
const ownedKeys = new Set(), journal = [], entries = [], images = [], pendingNetwork = [];
const report = {startedAt: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(),
  schema, services: 'Real PostgreSQL + SeaweedFS; isolated schema; real application routes',
  faultInjection: 'Only DB publish / S3 delete failures are injected over IPC; storage writes and queries are real.',
  passed: false, cases: [], screenshots: images};
let child, vite, browser, capturePage, created = false, childSequence = 0;
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const query = (sql, values = []) => pool.query(sql, values).then(r => r.rows);

async function startAPI(port, origin) {
  const current = spawn(process.execPath, ['--import', 'tsx', resolve(root, 'scripts/evidence-server.mjs')], {
    cwd: resolve(root, 'api'), env: {...process.env, DATABASE_URL: dbUrl.href, PORT: String(port), APP_ORIGIN: origin},
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  child = current; childSequence++;
  current.stdout.resume(); current.stderr.resume();
  current.on('message', message => {
    if (message.event === 'object') {ownedKeys.add(message.key); journal.push({...message, at: new Date().toISOString()});}
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Capture API startup timed out')), 45000);
    current.on('message', message => {if (message.event === 'ready') {clearTimeout(timeout); resolve();}});
    current.once('exit', code => {clearTimeout(timeout); reject(new Error(`Capture API exited (${code})`));});
  });
  return current.pid;
}
async function stopAPI() {
  if (!child || child.exitCode !== null) return;
  const stopped = once(child, 'exit'); child.kill('SIGTERM'); await stopped;
}
async function control(data) {
  const id = randomUUID();
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Capture control timed out')), 15000);
    const receive = message => {
      if (message.event !== 'reply' || message.id !== id) return;
      clearTimeout(timeout); child.off('message', receive);
      message.error ? reject(new Error(message.error)) : resolve();
    };
    child.on('message', receive); child.send({id, ...data});
  });
}

async function devtools(page) {
  const connection = await browser.newBrowserCDPSession();
  let target;
  for (let i=0; i<30 && !target; i++) {
    target = (await connection.send('Target.getTargets')).targetInfos.find(t => t.url.startsWith('devtools://'));
    if (!target) await pause(100);
  }
  if (!target) throw new Error('Chrome DevTools target missing');
  const {sessionId} = await connection.send('Target.attachToTarget', {targetId: target.targetId, flatten: false});
  let id = 0; const waiting = new Map();
  connection.on('Target.receivedMessageFromTarget', event => {
    if (event.sessionId !== sessionId) return;
    const message = JSON.parse(event.message), waiter = waiting.get(message.id);
    if (!waiter) return;
    waiting.delete(message.id); clearTimeout(waiter.timeout);
    message.error ? waiter.reject(new Error(message.error.message)) : waiter.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id, timeout = setTimeout(() => {waiting.delete(n); reject(new Error(`DevTools ${method} timed out`));}, 20000);
    waiting.set(n, {resolve, reject, timeout});
    connection.send('Target.sendMessageToTarget', {sessionId, message: JSON.stringify({id:n, method, params})}).catch(reject);
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
    if (result.exceptionDetails) throw new Error(`DevTools: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`);
    return result.result?.value;
  };
  await send('Page.enable');
  await evaluate(`(async()=>{window.captureUI=await import('./ui/legacy/legacy.js'); window.captureNetwork=await import('./panels/network/network.js'); window.captureLogs=await import('./models/logs/logs.js'); captureUI.DockController.DockController.instance().setDockSide('undocked'); await captureUI.InspectorView.InspectorView.instance().showPanel('network'); return true;})()`);
  await send('Emulation.setDeviceMetricsOverride', {width:1600, height:1200, deviceScaleFactor:1, mobile:false});
  return {
    async network(name, title, method, path, tab='response') {
      await evaluate(`captureUI.InspectorView.InspectorView.instance().showPanel('network').then(()=>true)`);
      // Editing the filter closes Chrome's request detail pane, so filter first
      // and only then open the chosen request/tab.
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x:150,y:68,button:'left',clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:150,y:68,button:'left',clickCount:1});
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',modifiers:2});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',modifiers:2});
      await send('Input.insertText',{text:path});
      await pause(1000); // DevTools debounces URL filtering and closes stale details.
      await evaluate(`(async()=>{
        const panel=captureNetwork.NetworkPanel.NetworkPanel.instance();
        const requests=[...captureLogs.NetworkLog.NetworkLog.instance().requests()];
        const request=requests.filter(r=>r.requestMethod===${JSON.stringify(method)}&&new URL(r.url()).pathname===${JSON.stringify(path)}).at(-1);
        if(!request)throw new Error('Request not found in DevTools');
        // revealAndHighlightRequest clears the user's URL filter. Select the
        // actual request and open its pane without resetting that filter.
        panel.networkLogView.selectRequest(request,false);
        panel.showRequestPanel(undefined,false); return true;
      })()`);
      // Choose the visible tab explicitly: Chrome's internal payload tab ID
      // differs across versions. Never accidentally capture POST headers/cookies.
      const label = {payload:'Payload',response:'Response',headers:'Headers'}[tab];
      let position=null;
      for(let i=0;i<40&&!position;i++) {
        position=await evaluate(`(()=>{const all=[];function walk(root){for(const el of root.querySelectorAll('*')){all.push(el);if(el.shadowRoot)walk(el.shadowRoot);}}walk(document);
          const target=all.find(el=>el.getAttribute('role')==='tab'&&el.getBoundingClientRect().width&&el.getBoundingClientRect().height&&(el.getAttribute('aria-label')===${JSON.stringify(label)}||el.textContent.trim()===${JSON.stringify(label)}));
          if(!target)return null;const r=target.getBoundingClientRect();return r.width&&r.height?{x:r.x+r.width/2,y:r.y+r.height/2}:null;})()`);
        if(!position)await pause(100);
      }
      if(!position) {
        const debug=await send('Page.captureScreenshot',{format:'png'});
        await writeFile(resolve(out,'failure-devtools.png'),Buffer.from(debug.data,'base64'));
      }
      assert.ok(position,'DevTools detail tab missing');
      await send('Input.dispatchMouseEvent',{type:'mousePressed',...position,button:'left',clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...position,button:'left',clickCount:1});
      await pause(450);
      const selected=await evaluate(`(()=>{const all=[];function walk(root){for(const el of root.querySelectorAll('*')){all.push(el);if(el.shadowRoot)walk(el.shadowRoot);}}walk(document);
        for(const el of all)if(el.classList.contains('cm-scroller'))el.scrollTop=0;
        return all.some(el=>el.getAttribute('role')==='tab'&&el.getBoundingClientRect().width&&el.getBoundingClientRect().height&&el.getAttribute('aria-selected')==='true'&&(el.getAttribute('aria-label')===${JSON.stringify(label)}||el.textContent.trim()===${JSON.stringify(label)}));})()`);
      if(!selected) {
        const debug=await send('Page.captureScreenshot',{format:'png'});
        await writeFile(resolve(out,'failure-devtools.png'),Buffer.from(debug.data,'base64'));
      }
      assert.equal(selected,true,'Refusing to capture the wrong DevTools tab');
      // Expand the real request pane. The unrelated request list can contain
      // Vite's ephemeral WebSocket URL token, so it must not enter published PNGs.
      await evaluate(`captureNetwork.NetworkPanel.NetworkPanel.instance().splitWidget.hideSidebar();true`);
      await pause(350);
      const shot = await send('Page.captureScreenshot', {format:'png'});
      await writeFile(resolve(out, name), Buffer.from(shot.data, 'base64'));
      images.push({file:name, title, kind:'Actual Chrome DevTools screenshot'});
    },
    async console(name, title, data) {
      await page.evaluate(({title,data}) => {
        console.clear();console.log(title);console.table(data);
        console.log(Array.isArray(data)?data.map(row=>JSON.stringify(row)).join('\n'):JSON.stringify(data,null,2));
      }, {title,data});
      await evaluate(`captureUI.InspectorView.InspectorView.instance().showPanel('console').then(()=>true)`);
      await pause(350);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(resolve(out,name),Buffer.from(shot.data,'base64'));
      images.push({file:name,title,kind:'Actual Chrome DevTools Console; values read from real services'});
      await evaluate(`captureUI.InspectorView.InspectorView.instance().showPanel('network').then(()=>true)`);
    }
  };
}

async function snapshot() {
  const photos = await query(`SELECT id,title,alt,width,height,status FROM "${schema}"."Photo" ORDER BY id`);
  const variants = await query(`SELECT "photoId",key,width,height,bytes,format FROM "${schema}"."PhotoVariant" ORDER BY "photoId",width`);
  const operations = await query(`SELECT kind,"photoId",keys,attempts,"leaseUntil" FROM "${schema}"."StorageOperation" ORDER BY "photoId"`);
  const objects = [];
  for (const id of new Set([...photos.map(p=>p.id), ...operations.map(o=>o.photoId)])) {
    const result = await s3.send(new ListObjectsV2Command({Bucket:config.s3.bucket, Prefix:`photos/${id}/`}));
    for (const o of result.Contents ?? []) objects.push({key:o.Key,bytes:o.Size});
  }
  return {photos,variants,operations,objects};
}
async function directUpload(page, names, extras={}) {
  const files = await Promise.all(names.map(async name => ({name,base64:(await readFile(resolve(root,'.runtime/fixtures',name))).toString('base64')})));
  return page.evaluate(async ({files,extras}) => {
    const bootstrap=await fetch('/api/auth/session').then(r=>r.json());
    const form=new FormData();
    const selected=extras.six?Array(6).fill(files[0]):files;
    form.append('metadata',extras.invalidMetadata?'broken JSON':JSON.stringify(selected.map(()=>({title:'Nghiệm thu upload',alt:'Bảng màu và hình khối dùng để kiểm thử gallery'}))));
    for(const f of selected) {
      const bytes=Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0));
      form.append('photos',new File([bytes],f.name,{type:f.name.endsWith('.png')?'image/png':'image/jpeg'}));
    }
    if(extras.overTotal)form.append('photos',new File([new Uint8Array(56*1024**2)],'over-total.jpg',{type:'image/jpeg'}));
    const response=await fetch('/api/photos',{method:'POST',headers:{'X-CSRF-Token':bootstrap.data.csrfToken},body:form});
    return {status:response.status,body:await response.json()};
  },{files,extras});
}

try {
  console.log('Creating disposable PostgreSQL schema; checking real S3.');
  await pool.query(`CREATE SCHEMA "${schema}"`); created=true;
  const connection=await pool.connect();
  try {await connection.query(`SET search_path TO "${schema}"`);await connection.query(await readFile(resolve(root,'api/prisma/migrations/202611270001_gallery/migration.sql'),'utf8'));}
  finally {connection.release();}
  const reservation=httpServer(); reservation.listen(0,'127.0.0.1'); await once(reservation,'listening');
  const apiPort=reservation.address().port; await new Promise(resolve=>reservation.close(resolve));
  vite=await viteServer({root:resolve(root,'web'),configFile:resolve(root,'web/vite.config.ts'),server:{host:'127.0.0.1',port:0,
    proxy:{'/api':`http://127.0.0.1:${apiPort}`,'/media':`http://127.0.0.1:${apiPort}`}}});
  await vite.listen();const base=`http://127.0.0.1:${vite.httpServer.address().port}`;
  const firstPid=await startAPI(apiPort,base);
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH??'/usr/bin/google-chrome',headless:true,
    args:['--auto-open-devtools-for-tabs','--no-sandbox','--disable-dev-shm-usage']});
  const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const page=await context.newPage(); capturePage=page; const dt=await devtools(page);
  page.on('response', response => {
    const request=response.request(), path=new URL(response.url()).pathname;
    if(!/^\/api\/photos(?:\/|$)|^\/media\//.test(path))return;
    pendingNetwork.push((async()=>{
      const headers=await response.allHeaders();
      let text=''; if(headers['content-type']?.includes('json'))text=await response.text().catch(()=> '');
      entries.push({at:new Date().toISOString(),method:request.method(),url:response.url(),status:response.status(),
        requestHeaders:Object.fromEntries(Object.entries(request.headers()).filter(([key])=>['content-type','if-none-match'].includes(key))),
        responseHeaders:Object.fromEntries(Object.entries(headers).filter(([key])=>['content-type','cache-control','etag','content-length'].includes(key))),
        response:text});
    })());
  });
  await page.goto(base+'/register?next=/upload');
  await page.getByLabel('Tên hiển thị').fill('Demo nghiệm thu');
  await page.getByLabel('Email',{exact:true}).fill(`capture-${randomBytes(4).toString('hex')}@example.com`);
  await page.getByLabel('Mật khẩu',{exact:true}).fill(randomBytes(20).toString('hex'));
  for(let attempt=0;attempt<2;attempt++) {
    const registration=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/register');
    await page.getByRole('button',{name:'Tạo tài khoản',exact:true}).click();
    const response=await registration;
    if(response.status()===201)break;
    const result=await response.json();
    if(result.error?.code!=='CSRF'||attempt===1)throw new Error(`Registration failed: HTTP ${response.status()} ${result.error?.code}`);
    await page.waitForTimeout(1000); // UI refreshes the CSRF bootstrap after this error.
  }
  await page.getByRole('dialog',{name:'Chia sẻ khoảnh khắc'}).waitFor();
  const mainFiles=['valid.jpg','valid-transparent.png','orientation-gps.jpg','fake.jpg','truncated.jpg'];
  await page.locator('input[type=file]').setInputFiles(mainFiles.map(name=>resolve(root,'.runtime/fixtures',name)));
  for(let i=0;i<5;i++)await page.locator('.upload-draft').nth(i).getByLabel('Mô tả ảnh').fill('Bảng màu và hình khối dùng kiểm thử upload');
  const uploadResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/photos');
  await page.getByRole('button',{name:'Chia sẻ ảnh',exact:true}).click();
  report.upload={status:(await uploadResponse).status(),body:await(await uploadResponse).json(),files:mainFiles};
  assert.deepEqual(report.upload.body.data.results.map(r=>r.ok),[true,true,true,false,false]);
  report.cases.push('5-file UI upload: JPEG + PNG + EXIF, fake and truncated rejected independently');
  await dt.network('01-upload-payload.png','Multipart Payload · 5 files','POST','/api/photos','payload');
  await dt.network('02-upload-response.png','Per-file Response · 3 success / 2 errors','POST','/api/photos');
  await page.screenshot({path:resolve(out,'03-upload-ui.png')}); images.push({file:'03-upload-ui.png',title:'Upload UI · real PostgreSQL/S3',kind:'Application screenshot'});
  console.log('Captured UI multipart, response and real storage rows.');
  report.persisted=await snapshot();
  assert.equal(report.persisted.photos.length,3);
  assert.equal(report.persisted.variants.length,report.persisted.objects.length);
  for(const v of report.persisted.variants)assert.equal(report.persisted.objects.find(o=>o.key===v.key)?.bytes,v.bytes);
  await dt.console('04-db-variants.png','REAL POSTGRESQL: SELECT photoId, key, width, height, bytes FROM PhotoVariant',report.persisted.variants);
  await dt.console('05-s3-list.png','REAL SEAWEEDFS: ListObjectsV2, same photoId prefixes',report.persisted.objects);
  const photoId=report.upload.body.data.results[0].photoId;
  const orientationId=report.upload.body.data.results[2].photoId;
  const metadata=await page.request.get(base+`/media/${orientationId}/1200.webp`);
  const outputMeta=await sharp(await metadata.body()).metadata(),sourceMeta=await sharp(resolve(root,'.runtime/fixtures/orientation-gps.jpg')).metadata();
  const alphaId=report.upload.body.data.results[1].photoId;
  const alpha=await page.request.get(base+`/media/${alphaId}/1200.webp`);
  const alphaMeta=await sharp(await alpha.body()).metadata();
  report.metadata=[{source:'orientation fixture',width:sourceMeta.width,height:sourceMeta.height,orientation:sourceMeta.orientation,hasEXIF:!!sourceMeta.exif},
    {source:'real WebP media',width:outputMeta.width,height:outputMeta.height,orientation:outputMeta.orientation??null,hasEXIF:!!outputMeta.exif},
    {source:'real PNG-derived media',hasAlpha:alphaMeta.hasAlpha}];
  assert.equal(outputMeta.exif,undefined);assert.equal(outputMeta.width,1200);assert.equal(outputMeta.height,800);assert.equal(alphaMeta.hasAlpha,true);
  await dt.console('06-metadata.png','Sharp metadata read from actual source and HTTP media bytes',report.metadata);
  await page.goto(base);
  report.responsive=[];
  for(const [name,width] of [['desktop',1440],['mobile',390]]) {
    await page.setViewportSize({width,height:1000});await page.reload();
    await page.locator('.photo-card img').first().evaluate(img=>img.decode());
    const values=await page.locator('.photo-card img').first().evaluate(img=>({viewport:innerWidth,DPR:devicePixelRatio,slotCSS:img.getBoundingClientRect().width,
      currentSrc:img.currentSrc,srcset:img.srcset,sizes:img.sizes,width:img.getAttribute('width'),height:img.getAttribute('height'),loading:img.loading,
      priority:img.fetchPriority,decoding:img.decoding,alt:img.alt}));
    report.responsive.push(values);
    await dt.console(`07-${name}-dom.png`,`${name.toUpperCase()} · real DOM/currentSrc · DPR=1`,values);
    await page.screenshot({path:resolve(out,`08-${name}-ui.png`)});images.push({file:`08-${name}-ui.png`,title:`Real gallery · ${name} ${width}px`,kind:'Application screenshot'});
  }
  await page.setViewportSize({width:1440,height:1000});
  // A public media GET has no request Cookie/CSRF when sent from this fresh page context.
  const mediaPath=`/media/${photoId}/320.webp`;
  report.cache=await page.evaluate(async path=>{
    const first=await fetch(path,{cache:'no-store',credentials:'omit'}),etag=first.headers.get('etag');await first.arrayBuffer();
    const second=await fetch(path,{cache:'no-store',credentials:'omit',headers:{'If-None-Match':etag}});
    return {url:path,first:first.status,conditional:second.status,etag,contentType:first.headers.get('content-type'),cacheControl:first.headers.get('cache-control')};
  },mediaPath);
  assert.equal(report.cache.first,200);assert.equal(report.cache.conditional,304);
  await dt.network('09-media-headers.png','Media GET 304 · ETag + response headers · no cookies','GET',mediaPath,'headers');
  await dt.console('09b-media-values.png','Headers read from actual HTTP 200; conditional request returned 304',report.cache);
  report.limits=await directUpload(page,['valid.jpg','over-10mib.jpg','over-40mp.jpg']);
  assert.equal(report.limits.status,200);assert.deepEqual(report.limits.body.data.results.map(r=>r.ok),[true,false,false]);
  assert.equal(report.limits.body.data.results[1].error.code,'FILE_TOO_LARGE');assert.equal(report.limits.body.data.results[2].error.code,'PIXEL_LIMIT');
  await dt.network('10-byte-pixel-response.png','Mixed valid / over-byte / over-pixel · per-file errors','POST','/api/photos');
  report.noFiles=await directUpload(page,[]);assert.equal(report.noFiles.status,400);
  report.sixFiles=await directUpload(page,['valid.jpg'],{six:true});assert.equal(report.sixFiles.status,400);
  await dt.network('11-six-files.png','6-file request rejected before publication','POST','/api/photos');
  report.overTotal=await directUpload(page,[],{overTotal:true});assert.equal(report.overTotal.status,413);
  await dt.network('12-total-limit.png','Total request >55 MiB · HTTP 413','POST','/api/photos');
  assert.equal((await snapshot()).photos.length,4,'Rejected request/file cases must not publish extra photos');
  console.log('Captured byte/pixel/total limits, responsive DOM, media 304 and metadata.');
  const pidBefore=child.pid;await stopAPI();const pidAfter=await startAPI(apiPort,base);assert.notEqual(pidBefore,pidAfter);
  await page.reload();
  const identity=await page.evaluate(()=>fetch('/api/auth/session').then(r=>r.json()).then(j=>({loggedIn:!!j.data.user,displayName:j.data.user?.displayName})));
  const afterRestart=await page.request.get(base+mediaPath);assert.equal(afterRestart.status(),200);assert.equal(identity.loggedIn,true);
  report.restart={actualProcessRestart:true,pidBefore,pidAfter,sessionSurvived:identity.loggedIn,mediaStatus:afterRestart.status()};
  await dt.console('13-restart.png','Actual API process stopped/restarted; same PostgreSQL session and media',report.restart);
  await control({command:'faults',publish:true});const journalStart=journal.length;
  report.dbFailure=await directUpload(page,['valid.jpg']);assert.equal(report.dbFailure.body.data.results[0].error.code,'SAVE_FAILED');
  await dt.network('14-db-failure-response.png','Injected publish failure after real S3 PUT · SAVE_FAILED','POST','/api/photos');
  await control({command:'faults'});
  const failureJournal=journal.slice(journalStart),failedKeys=[...new Set(failureJournal.map(e=>e.key))];
  const absence=[];
  for(const key of failedKeys) {
    try {await s3.send(new HeadObjectCommand({Bucket:config.s3.bucket,Key:key}));assert.fail('Compensated object still exists');}
    catch(error) {assert.equal(error.$metadata?.httpStatusCode,404);absence.push({key,status:404});}
  }
  report.compensation={journal:failureJournal,remainingOperations:(await snapshot()).operations,objectsAbsent:absence};
  assert.ok(failureJournal.some(e=>e.action==='PUT+HEAD'&&e.status===200));assert.equal(report.compensation.remainingOperations.length,0);
  await dt.console('15-compensation.png','Real S3 PUT+HEAD before failure; DELETE and HEAD 404 after cleanup',failureJournal);
  await control({command:'faults',delete:true});
  await page.goto(base+`/photos/${photoId}`);
  await page.getByRole('button',{name:'Xóa ảnh',exact:true}).click();
  const deletion=page.waitForResponse(r=>r.request().method()==='DELETE');
  await page.getByRole('dialog').getByRole('button',{name:'Xóa ảnh',exact:true}).click();
  assert.equal((await deletion).status(),202);
  report.hidden=await snapshot();assert.ok(report.hidden.operations.some(o=>o.photoId===photoId));
  report.deletedMedia=await page.evaluate(async({path,etag})=>fetch(path,{cache:'no-store',credentials:'omit',headers:{'If-None-Match':etag}}).then(r=>r.status),{path:mediaPath,etag:report.cache.etag});
  assert.equal(report.deletedMedia,404);
  await dt.network('16-hidden-media.png','Photo hidden · old URL + old ETag returns 404','GET',mediaPath,'headers');
  await dt.console('17-pending-delete.png','Real pending StorageOperation while injected S3 delete is unavailable',report.hidden.operations);
  await control({command:'faults'});await control({command:'cleanup-due'});
  report.retrySchedule='The isolated test retry deadline was advanced over IPC, then real PhotoService.cleanup was called; this does not measure periodic-worker timing.';
  report.afterDelete=await snapshot();assert.ok(!report.afterDelete.photos.some(p=>p.id===photoId));
  assert.equal(report.afterDelete.photos.length,3);
  assert.ok(!report.afterDelete.objects.some(o=>o.key.startsWith(`photos/${photoId}/`)));
  await dt.console('18-delete-cleaned.png','After retry: no Photo/PhotoVariant/object for deleted photoId',
    {photoId,photoRows:report.afterDelete.photos.filter(p=>p.id===photoId).length,
      variantRows:report.afterDelete.variants.filter(v=>v.photoId===photoId).length,
      objectRows:report.afterDelete.objects.filter(o=>o.key.startsWith(`photos/${photoId}/`)).length,operationRows:report.afterDelete.operations.length});
  report.cases.push('Real Photo/PhotoVariant and object keys/bytes match','Orientation normalized, EXIF stripped, PNG alpha preserved',
    'Desktop/mobile DOM/currentSrc + Network','ETag conditional GET 304','Per-file byte/pixel limits, request count and total limits',
    'Actual API process restart preserves session and media','Injected DB publish failure compensates real S3 objects',
    'Injected delete outage hides photo, keeps operation; retry removes metadata and objects');
  report.passed=true;
} catch(error) {
  report.error=error.message;
  await capturePage?.screenshot({path:resolve(out,'failure-ui.png')}).catch(()=>{});
  throw error;
} finally {
  await Promise.allSettled(pendingNetwork);
  await browser?.close();await stopAPI();await vite?.close();
  if(created) {
    for(const rows of [await query(`SELECT key FROM "${schema}"."PhotoVariant"`).catch(()=>[]),
      await query(`SELECT unnest(keys) AS key FROM "${schema}"."StorageOperation"`).catch(()=>[])])for(const row of rows)ownedKeys.add(row.key);
    for(const key of ownedKeys)await s3.send(new DeleteObjectCommand({Bucket:config.s3.bucket,Key:key}));
    await pool.query(`DROP SCHEMA "${schema}" CASCADE`);report.testDataRemoved=true;
  }
  await pool.end();s3.destroy();report.finishedAt=new Date().toISOString();
  await writeFile(resolve(out,'report.json'),JSON.stringify({...report,network:entries,journal},null,2));
}

// Publish only sanitized data and the screenshots, never auth/bootstrap traffic.
assert.equal(report.passed,true);
const published=resolve(root,'presentation/assets/evidence');await mkdir(published,{recursive:true});
for(const image of images)await copyFile(resolve(out,image.file),resolve(published,image.file));
await copyFile(resolve(out,'report.json'),resolve(published,'report.json'));
const har={log:{version:'1.2',creator:{name:'LUMA evidence capture (sanitized)',version:'1'},entries:entries.map(e=>({
  startedDateTime:e.at,time:0,request:{method:e.method,url:e.url,httpVersion:'HTTP/1.1',cookies:[],queryString:[],headers:Object.entries(e.requestHeaders).map(([name,value])=>({name,value})),headersSize:-1,bodySize:-1},
  response:{status:e.status,statusText:'',httpVersion:'HTTP/1.1',cookies:[],headers:Object.entries(e.responseHeaders).map(([name,value])=>({name,value})),
    content:{size:Buffer.byteLength(e.response),mimeType:e.responseHeaders['content-type']??'',...(e.response?{text:e.response}:{})},redirectURL:'',headersSize:-1,bodySize:-1},
  cache:{},timings:{send:0,wait:0,receive:0},_note:'Auth traffic, cookies/tokens, binary bodies and timing measurements omitted. Multipart evidence is in the actual DevTools Payload screenshot.'}))}};
await writeFile(resolve(published,'network.sanitized.har'),JSON.stringify(har,null,2));
const renderTable=(title,rows)=>`<h2>${escape(title)}</h2><pre>${escape(JSON.stringify(rows,null,2))}</pre>`;
const html=`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LUMA · Bằng chứng thực nghiệm</title><style>body{font:17px/1.6 system-ui;margin:40px auto;padding:0 24px;max-width:1200px;color:#18212e}h1,h2{color:#083b79}a{color:#0874bb}figure{margin:34px 0;border-top:2px solid #083b79;padding-top:15px}img{width:100%;height:auto;border:1px solid #dbe2e9}figcaption{font-size:15px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f6f9;padding:20px;font-size:14px}.callout{border-left:4px solid #df1740;padding:15px;background:#fff2f4}</style><h1>LUMA · Bằng chứng chạy thật</h1><p>${escape(report.startedAt)} → ${escape(report.finishedAt)} · Commit nền ${escape(report.commit)} (working tree có thay đổi) · Schema ${escape(schema)}</p><p class="callout">PostgreSQL và SeaweedFS thật; app chạy trong schema test riêng. DB publish và S3 delete được tiêm lỗi có kiểm soát. Đã dọn schema/object test sau khi thu; ảnh và JSON là kết quả của cùng lần chạy. Không restart SeaweedFS. Các panel bên dưới là ảnh chụp Chrome DevTools thật, không phải giao diện Network mô phỏng.</p><p><a href="index.html">← Về slide</a> · <a href="assets/evidence/report.json">Report + dữ liệu gốc đã lọc</a> · <a href="assets/evidence/network.sanitized.har">HAR đã loại dữ liệu xác thực</a></p><h2>Các ca đã đạt</h2><ul>${report.cases.map(c=>`<li>${escape(c)}</li>`).join('')}</ul>${images.map(i=>`<figure id="${escape(i.file.replace('.png',''))}"><h2>${escape(i.title)}</h2><a href="assets/evidence/${escape(i.file)}"><img loading="lazy" src="assets/evidence/${escape(i.file)}" alt="${escape(i.title)}"></a><figcaption>${escape(i.kind)} · ${escape(schema)}</figcaption></figure>`).join('')}${renderTable('PhotoVariant và object trước khi xóa',report.persisted)}${renderTable('Metadata đọc từ bytes thực',report.metadata)}${renderTable('Restart tiến trình API',report.restart)}${renderTable('Bù trừ khi publish lỗi',report.compensation)}${renderTable('Sau cleanup thao tác xóa',report.afterDelete)}<p>HAR không chứa auth/cookie/token, binary body hoặc số đo timing; không dùng file này để kết luận hiệu năng. Payload được chứng minh bằng ảnh DevTools. Chỉ schema/object của lần thu được dọn; gallery chính không thay đổi.</p></html>`;
await writeFile(resolve(root,'presentation/evidence.html'),html);
console.log('Evidence captured and verified. Isolated test data removed. Open block11/presentation/evidence.html');
