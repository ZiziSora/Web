import {mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium, type Page} from 'playwright-core';
import sharp from 'sharp';
import {fixture} from '../api/test/fixtures.js';

const root=fileURLToPath(new URL('../',import.meta.url)),artifacts=resolve(root,'artifacts/browser');
await mkdir(artifacts,{recursive:true});
const f=fixture();
const owner={id:'browser-fixture-author',displayName:'An Nhiên',email:'author@example.com',passwordHash:'fixture-not-used-for-login',createdAt:new Date()};
await f.repo.createUser(owner);
const scenes=[
  {title:'Một buổi chiều rất xanh',alt:'Những triền đồi xanh dưới ánh nắng cuối ngày',sky:'#d5e6de',sun:'#fff1bf',back:'#7b9d82',front:'#345d48'},
  {title:'Đi qua một ngày bình yên',alt:'Đồi núi màu lam trải dài dưới bầu trời buổi sớm',sky:'#d5e6ec',sun:'#fff9df',back:'#8ca9ba',front:'#456a7e'},
  {title:'Khoảng lặng',alt:'Những ngọn đồi nâu hồng dưới bầu trời cuối chiều',sky:'#eddeda',sun:'#f8eab5',back:'#c1988b',front:'#82685d'},
  {title:'Nhìn từ phía bên kia',alt:'Những dãy núi xanh mờ trong nắng',sky:'#e8eddf',sun:'#faf4cb',back:'#a0af8d',front:'#5f7957'}
];
const buffers:Buffer[]=[];
for(const scene of scenes){
  const source=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1200"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${scene.sky}"/><stop offset="1" stop-color="#f6f3e8"/></linearGradient></defs><rect width="1800" height="1200" fill="url(#sky)"/><circle cx="1270" cy="320" r="135" fill="${scene.sun}"/><path d="M-100 900 Q350 220 1000 920 T1900 600 V1300 H-100Z" fill="${scene.back}"/><path d="M-100 1150 Q700 370 1500 950 T1900 1000 V1300 H-100Z" fill="${scene.front}"/></svg>`);
  const pipeline=sharp(source);
  if(scene===scenes[scenes.length-1]) pipeline.resize(1800,2400,{fit:'cover'});
  const data=await pipeline.png().toBuffer();buffers.push(data);
  await f.service.upload(owner.id,data,{title:scene.title,alt:scene.alt});
}
const http=f.app.listen(0,'127.0.0.1');
await new Promise<void>(resolve=>http.once('listening',resolve));
const address=http.address();if(!address||typeof address==='string')throw new Error('Missing HTTP address');
const target=`http://127.0.0.1:${address.port}`;
const vite=await createServer({root:resolve(root,'web'),configFile:resolve(root,'web/vite.config.ts'),server:{host:'127.0.0.1',port:0,proxy:{'/api':target,'/media':target}}});
await vite.listen();
const viteAddress=vite.httpServer!.address();if(!viteAddress||typeof viteAddress==='string')throw new Error('Missing Vite address');
const base=`http://127.0.0.1:${viteAddress.port}`;
// Browser Origin must match the frontend origin, as it does in real deployments.
f.config.origin=base;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH??['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
async function checkPhotoViewer(page:Page, screenshot:string) {
  const trigger=page.getByRole('button',{name:'Phóng to ảnh',exact:true}).first();
  await trigger.click();
  const viewer=page.getByRole('dialog',{name:'Ảnh phóng to',exact:true});
  await viewer.waitFor();
  const img=viewer.locator('img');
  await img.evaluate(async(image:HTMLImageElement)=>{await image.decode();});
  await page.waitForFunction(()=>document.querySelector<HTMLImageElement>('.photo-viewer img')?.style.visibility==='visible');
  assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden');
  assert.ok((await img.getAttribute('src'))?.endsWith('/1600.webp'));
  const bounds=await img.boundingBox();assert.ok(bounds);
  const viewport=page.viewportSize()!;
  assert.ok(bounds.x>=0 && bounds.y>=0 && bounds.x+bounds.width<=viewport.width+1 && bounds.y+bounds.height<=viewport.height+1);
  const ratio=await img.evaluate((image:HTMLImageElement)=>({actual:image.width/image.height,natural:image.naturalWidth/image.naturalHeight}));
  assert.ok(Math.abs(ratio.actual-ratio.natural)<0.01);
  await img.click();assert.equal(await viewer.isVisible(),true);
  await viewer.getByRole('button',{name:'Đóng ảnh phóng to'}).focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>!!document.activeElement?.closest('.photo-viewer')),true);
  await page.screenshot({path:resolve(artifacts,screenshot)});
  await page.keyboard.press('Escape');await viewer.waitFor({state:'detached'});
  assert.equal(await trigger.evaluate(element=>element===document.activeElement),true);
  assert.notEqual(await page.evaluate(()=>document.body.style.overflow),'hidden');
  await trigger.click();await viewer.click({position:{x:5,y:5}});await viewer.waitFor({state:'detached'});
  await trigger.click();await viewer.getByRole('button',{name:'Đóng ảnh phóng to'}).click();await viewer.waitFor({state:'detached'});
}
const errors:string[]=[],report:Record<string,unknown>={};
try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  const mediaRequests:string[]=[];page.on('request',r=>{if(r.url().includes('/media/'))mediaRequests.push(r.url());});
  await page.goto(base);await page.locator('.photo-card').first().waitFor();
  await page.locator('.photo-card img').first().evaluate(async(img:HTMLImageElement)=>{await img.decode();});
  assert.equal(await page.locator('.photo-card').count(),4);
  const image=await page.locator('.photo-card img').first().evaluate((img:HTMLImageElement)=>({src:img.currentSrc,srcset:img.srcset,sizes:img.sizes,width:img.width,height:img.height,loading:img.loading,priority:img.fetchPriority,decoding:img.decoding}));
  assert.equal(image.loading,'eager');assert.equal(image.priority,'high');assert.equal(image.decoding,'async');assert.ok(image.srcset.includes('320w'));assert.ok(!image.src.endsWith('/1600.webp'));
  assert.equal(await page.locator('.photo-card img').nth(1).getAttribute('loading'),'lazy');
  await page.screenshot({path:resolve(artifacts,'desktop-feed.png')});
  await checkPhotoViewer(page,'desktop-photo-viewer.png');
  await page.locator('.photo-link').first().click();
  await checkPhotoViewer(page,'desktop-detail-viewer.png');
  await page.goto(base);await page.locator('.photo-card').first().waitFor();
  const zoom=page.getByRole('button',{name:'Phóng to ảnh',exact:true}).first();
  await page.route('**/media/**/1600.webp',route=>route.abort());
  await zoom.click();
  const viewer=page.getByRole('dialog',{name:'Ảnh phóng to'});
  await viewer.getByRole('button',{name:'Thử lại'}).waitFor();
  await page.unroute('**/media/**/1600.webp');
  await viewer.getByRole('button',{name:'Thử lại'}).click();
  await viewer.locator('img').evaluate(async(img:HTMLImageElement)=>{await img.decode();});
  await viewer.getByRole('button',{name:'Đóng ảnh phóng to'}).click();
  await page.getByRole('link',{name:'Tạo ảnh mới',exact:true}).first().click();
  await page.getByRole('link',{name:'Đăng ký',exact:true}).click();
  await page.getByLabel('Tên hiển thị').fill('Minh An');await page.getByLabel('Email',{exact:true}).fill('browser-member@example.com');await page.getByLabel('Mật khẩu',{exact:true}).fill('browser-test-password-123');
  await page.getByRole('button',{name:'Tạo tài khoản',exact:true}).click();
  await page.getByRole('dialog',{name:'Chia sẻ khoảnh khắc'}).waitFor();
  await page.locator('input[type=file]').setInputFiles([{name:'mot.png',mimeType:'image/png',buffer:buffers[0]},{name:'too-big.jpg',mimeType:'image/jpeg',buffer:Buffer.alloc(f.config.maxFileBytes+1)},{name:'hai.png',mimeType:'image/png',buffer:buffers[1]}]);
  assert.equal(await page.locator('.upload-draft').count(),2);
  await page.getByText('Đã bỏ 1 ảnh vượt 10 MiB. Các ảnh còn lại vẫn được chọn.',{exact:true}).waitFor();
  await page.locator('.upload-draft').nth(0).getByLabel('Tiêu đề').fill('Góc nhìn đầu tiên');await page.locator('.upload-draft').nth(0).getByLabel('Mô tả ảnh').fill('Đồi xanh dưới nắng');
  await page.locator('.upload-draft').nth(1).getByLabel('Mô tả ảnh').fill('Dãy núi lúc sáng sớm');
  await page.screenshot({path:resolve(artifacts,'desktop-upload.png')});
  await page.getByRole('button',{name:'Chia sẻ ảnh',exact:true}).click();
  await page.getByRole('button',{name:'Xem ảnh của tôi',exact:true}).click();
  await page.locator('.photo-grid>a').first().waitFor();assert.equal(await page.locator('.photo-grid>a').count(),2);
  await page.reload();await page.locator('.photo-grid>a').first().waitFor();
  await page.locator('.photo-grid>a').first().click();
  await page.getByRole('button',{name:'Sửa',exact:true}).click();
  await page.getByLabel('Tiêu đề',{exact:true}).fill('Đã sửa tiêu đề');
  await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();await page.getByRole('heading',{name:'Đã sửa tiêu đề'}).waitFor();
  await page.getByRole('button',{name:'Xóa ảnh',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Xóa ảnh',exact:true}).click();
  await page.locator('.photo-grid>a').first().waitFor();assert.equal(await page.locator('.photo-grid>a').count(),1);
  await page.screenshot({path:resolve(artifacts,'desktop-profile.png'),fullPage:true});
  const mobile=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});const phone=await mobile.newPage();phone.on('pageerror',e=>errors.push(e.message));
  await phone.goto(base);await phone.locator('.photo-card').first().waitFor();await phone.locator('.photo-card img').first().evaluate(async(img:HTMLImageElement)=>{await img.decode();});
  assert.equal(await phone.locator('.bottom-nav').isVisible(),true);
  assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await phone.screenshot({path:resolve(artifacts,'mobile-feed.png')});
  await checkPhotoViewer(phone,'mobile-photo-viewer.png');
  await phone.locator('.mobile-header').getByRole('link',{name:'Tạo ảnh mới'}).click();
  await phone.getByLabel('Email',{exact:true}).fill('browser-member@example.com');await phone.getByLabel('Mật khẩu',{exact:true}).fill('browser-test-password-123');await phone.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await phone.getByRole('dialog').waitFor();
  await phone.locator('input[type=file]').setInputFiles([{name:'mobile.png',mimeType:'image/png',buffer:buffers[2]}]);
  await phone.getByLabel('Mô tả ảnh').fill('Những đồi núi màu hồng');
  await phone.screenshot({path:resolve(artifacts,'mobile-upload.png')});
  assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await phone.keyboard.press('Tab');assert.equal(await phone.evaluate(()=>!!document.activeElement?.closest('[role=dialog]')),true);
  await phone.getByRole('button',{name:'Chia sẻ ảnh',exact:true}).click();await phone.getByRole('button',{name:'Xem ảnh của tôi',exact:true}).click();await phone.locator('.photo-grid>a').first().waitFor();
  await phone.screenshot({path:resolve(artifacts,'mobile-profile.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  Object.assign(report,{passed:true,desktop:'1440x1000',mobile:'390x844',responsiveImage:image,mediaRequests,checks:['registration','session reload','2-file upload','per-file results','edit','delete','responsive layout','native image loading','modal keyboard focus','photo viewer desktop/mobile and detail','photo viewer aspect ratio, backdrop, Escape, focus and retry'],note:'In-memory repositories and generated landscape fixtures; real PostgreSQL/S3 checks are separate.'});
  await writeFile(resolve(artifacts,'report.json'),JSON.stringify(report,null,2));
  console.info('Browser checks passed: desktop/mobile auth, batch upload, edit/delete and responsive images.');
}catch(error){console.error(error);throw error;}finally{await browser.close();await vite.close();await new Promise<void>(resolve=>{http.close(()=>resolve());http.closeAllConnections();});}
