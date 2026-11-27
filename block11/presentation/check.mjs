// Local presentation checks only: no app, credentials, database or S3 access.
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile, access} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve, dirname} from 'node:path';
import {chromium} from 'playwright-core';

const root = dirname(fileURLToPath(import.meta.url));
const artifacts = resolve(root, '../artifacts/presentation');
await mkdir(artifacts, {recursive: true});
const url = pathToFileURL(resolve(root, 'index.html')).href;
const errors = [], requests = [], measurements = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync),
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']
});
try {
  const page = await browser.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(request.url()));
  await page.goto(url);
  assert.equal(await page.locator('.slide').count(), 14);
  assert.equal(await page.locator('[data-appendix="false"]').count(), 10);
  assert.equal(await page.locator('#slide-picker option').count(), 14);
  const links = await page.locator('a[href]').evaluateAll(links => links.map(a => a.href));
  for (const href of new Set(links)) {
    if (href.startsWith('file:')) await access(fileURLToPath(href.split('#')[0]));
  }
  for (const [label, viewport] of Object.entries({laptop: {width: 1366, height: 768}, projector: {width: 1920, height: 1080}})) {
    await page.setViewportSize(viewport);
    for (let index = 0; index < 14; index++) {
      await page.locator('#slide-picker').selectOption(String(index));
      await page.locator('.slide.active img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
      const bounds = await page.locator('.slide.active .body').evaluate(body => {
        const box = body.getBoundingClientRect();
        const leaves = [...body.querySelectorAll('*')].filter(el => getComputedStyle(el).display !== 'none');
        const overflow = leaves.filter(el => {
          const r = el.getBoundingClientRect();
          return r.width && r.height && (r.bottom > box.bottom + 2 || r.right > box.right + 2 || r.left < box.left - 2);
        }).map(el => `${el.tagName}.${el.className?.baseVal ?? el.className}: ${el.textContent.slice(0, 65)}`);
        return {id: body.closest('.slide').id, height: body.clientHeight, scrollHeight: body.scrollHeight,
          width: body.clientWidth, scrollWidth: body.scrollWidth, overflow};
      });
      measurements.push({viewport: label, ...bounds});
      assert.ok(bounds.scrollHeight <= bounds.height + 2 && bounds.scrollWidth <= bounds.width + 2 && !bounds.overflow.length,
        `${label}/${bounds.id}: ${JSON.stringify(bounds)}`);
      await page.screenshot({path: resolve(artifacts, `${label}-${String(index + 1).padStart(2, '0')}.png`)});
    }
  }
  await page.setViewportSize({width: 1366, height: 768});
  await page.keyboard.press('Home');
  assert.match(page.url(), /#slide-1$/);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.slide.active').getAttribute('id'), 'slide-2');
  await page.keyboard.press('End');
  assert.equal(await page.locator('.slide.active').getAttribute('id'), 'slide-14');
  await page.locator('#appendix').click();
  assert.match(page.url(), /#slide-1$/);
  await page.locator('#appendix').click();
  assert.match(page.url(), /#slide-11$/);
  await page.goto(url + '#slide-6');
  assert.equal(await page.locator('.slide.active').getAttribute('id'), 'slide-6');
  await page.keyboard.press('n');
  await page.locator('#notes-drawer').waitFor({state: 'visible'});
  assert.ok((await page.locator('.notes-content').innerText()).includes('SQL chỉ đọc'));
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator('#notes-drawer').evaluate(drawer => drawer.contains(document.activeElement)), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#notes-drawer').isVisible(), false);
  await page.keyboard.press('ArrowRight');
  assert.match(page.url(), /#slide-7$/);
  if (await page.locator('#fullscreen').isVisible()) {
    await page.locator('#fullscreen').click();
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true);
    await page.evaluate(() => document.exitFullscreen());
  }
  await page.evaluate(() => {window.print = () => {window.presentationPrintCalled = true;};});
  await page.locator('#print').click();
  assert.equal(await page.evaluate(() => window.presentationPrintCalled), true);
  await page.emulateMedia({media: 'print'});
  assert.equal(await page.locator('.slide:visible').count(), 14);
  const pdf = await page.pdf({path: resolve(artifacts, 'luma-demo.pdf'), preferCSSPageSize: true, printBackground: true});
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 14);
  const noJS = await browser.newContext({javaScriptEnabled: false, viewport: {width: 1366, height: 768}});
  const plain = await noJS.newPage();
  await plain.goto(url);
  assert.equal(await plain.locator('.slide:visible').count(), 14);
  assert.equal(await plain.locator('.nav').isVisible(), false);
  assert.ok(await plain.evaluate(() => document.documentElement.scrollHeight > innerHeight * 10));
  await plain.screenshot({path: resolve(artifacts, 'no-js.png')});
  await noJS.close();
  const evidencePath = resolve(root, 'evidence.html');
  if (existsSync(evidencePath)) {
    const evidence = JSON.parse(await readFile(resolve(root, 'assets/evidence/report.json'), 'utf8'));
    const har = JSON.parse(await readFile(resolve(root, 'assets/evidence/network.sanitized.har'), 'utf8'));
    assert.equal(evidence.passed, true); assert.equal(evidence.testDataRemoved, true);
    assert.equal(evidence.cache.conditional, 304); assert.equal(evidence.deletedMedia, 404);
    assert.notEqual(evidence.restart.pidBefore, evidence.restart.pidAfter);
    assert.ok(evidence.compensation.objectsAbsent.every(object => object.status === 404));
    for (const entry of har.log.entries) {
      assert.match(new URL(entry.request.url).pathname, /^\/(api\/photos|media\/)/);
      assert.ok([...entry.request.headers, ...entry.response.headers].every(header => !/cookie|csrf|authorization/i.test(header.name)));
      assert.deepEqual(entry.request.cookies, []); assert.deepEqual(entry.response.cookies, []);
    }
    const proofPage = await browser.newPage({viewport: {width: 1440, height: 1000}});
    proofPage.on('request', request => requests.push(request.url()));
    proofPage.on('pageerror', error => errors.push(error.message));
    await proofPage.goto(pathToFileURL(evidencePath).href);
    await proofPage.locator('img').evaluateAll(images => Promise.all(images.map(image => {image.loading='eager'; return image.decode();})));
    assert.equal(await proofPage.locator('img').count(), evidence.screenshots.length);
    await proofPage.screenshot({path: resolve(artifacts, 'evidence-overview.png')});
    await proofPage.close();
  }
  assert.deepEqual(errors, []);
  assert.ok(requests.every(request => request.startsWith('file:') || request.startsWith('data:')), 'Deck made a network request');
  await writeFile(resolve(artifacts, 'report.json'), JSON.stringify({passed: true, slides: 14, main: 10, appendices: 4,
    checks: ['28 slide/viewport layouts', 'local assets and source links', 'keyboard and dropdown', 'deep link',
      'appendix jump', 'notes and focus', 'fullscreen', '14-page PDF', 'no-JS scrolling', 'no network requests'], measurements}, null, 2));
  console.log('Presentation checks passed: 14 slides, laptop/projector, controls, notes, print and no-JS.');
  console.log('Screenshots, PDF and report: block11/artifacts/presentation/');
} finally {await browser.close();}
