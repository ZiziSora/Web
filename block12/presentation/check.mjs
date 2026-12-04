import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { access, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(root, '../../.cache/block12-presentation');
const url = pathToFileURL(resolve(root, 'index.html')).href;
const slideCount = 11;
const executablePath = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find(existsSync);

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const issues = [];
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  page.on('pageerror', error => issues.push(error.message));
  page.on('requestfailed', request => issues.push(request.url()));
  await page.goto(url);

  assert.equal(await page.locator('.slide').count(), slideCount);
  assert.equal(await page.locator('#slide-picker option').count(), slideCount);
  assert.match(await page.locator('#slide-1 h1').textContent(), /Chat nhiều phòng/);

  const links = await page.locator('.speaker-notes a').evaluateAll(nodes => nodes.map(node => node.href));
  await Promise.all([...new Set(links)].filter(link => link.startsWith('file:'))
    .map(link => access(fileURLToPath(link))));

  for (const [label, viewport] of Object.entries({
    laptop: { width: 1366, height: 768 },
    projector: { width: 1920, height: 1080 },
  })) {
    await page.setViewportSize(viewport);
    for (let i = 0; i < slideCount; i++) {
      await page.locator('#slide-picker').selectOption(String(i));
      const active = page.locator('.slide.active');
      assert.equal(await active.getAttribute('id'), `slide-${i + 1}`);
      const overflow = await active.evaluate(slide => {
        const body = slide.querySelector('.body');
        const bounds = body.getBoundingClientRect();
        const footer = slide.querySelector('.footer').getBoundingClientRect();
        return [...body.querySelectorAll('*')].flatMap(node => {
          const box = node.getBoundingClientRect();
          if (!box.width || !box.height) return [];
          const outside = box.left < bounds.left - 2 || box.right > bounds.right + 2
            || box.bottom > Math.min(bounds.bottom, footer.top) + 2;
          return outside ? [node.textContent.trim().slice(0, 80)] : [];
        });
      });
      assert.deepEqual(overflow, [], `${label} slide ${i + 1} overflows`);
      await active.screenshot({ path: resolve(output, `${label}-${String(i + 1).padStart(2, '0')}.png`) });
    }
  }

  await page.goto(url + '#slide-4');
  assert.equal(await page.locator('.slide.active').getAttribute('id'), 'slide-4');
  await page.keyboard.press('ArrowRight');
  assert.match(page.url(), /#slide-5$/);
  await page.keyboard.press('n');
  assert.equal(await page.locator('#notes-drawer').isVisible(), true);
  assert.match(await page.locator('.notes-content pre').textContent(), /message\.send/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#notes-drawer').isVisible(), false);
  await page.keyboard.press('End');
  assert.match(page.url(), /#slide-11$/);
  await page.locator('#first').click();
  assert.match(page.url(), /#slide-1$/);
  await page.evaluate(() => { window.print = () => { document.body.dataset.printClicked = 'yes'; }; });
  await page.locator('#print').click();
  assert.equal(await page.locator('body').getAttribute('data-print-clicked'), 'yes');
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.slide:visible').count(), slideCount);
  const pdf = await page.pdf({
    path: resolve(output, 'block12-slides.pdf'),
    preferCSSPageSize: true,
    printBackground: true,
  });
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, slideCount);
  assert.deepEqual(issues, []);

  const noJS = await browser.newContext({ javaScriptEnabled: false, offline: true });
  const plain = await noJS.newPage();
  await plain.goto(url);
  assert.equal(await plain.locator('.slide:visible').count(), slideCount);
  assert.equal(await plain.locator('.nav').isVisible(), false);
  console.log(`OK · ${slideCount} slides at two viewport sizes · offline · navigation and notes · ${slideCount}-page PDF`);
} finally {
  await browser.close();
}
