import { randomUUID } from 'node:crypto';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { PrismaPg } from '@prisma/adapter-pg';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { WebSocket } from 'ws';
import { config } from '../api/config.js';
import { PrismaClient } from '../api/generated/prisma/client.js';
import { createStorage } from '../api/storage.js';
import type { ClientEvent, ServerEvent } from '../shared/protocol.js';

let db: PrismaClient;
let storage: ReturnType<typeof createStorage>;
let api: ChildProcess | undefined;
let settings: ReturnType<typeof config>;
const stamp = randomUUID().slice(0, 12);

async function launchApi() {
  api = fork('tests/api-fixture.ts', [], { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  await response(api, 'ready');
}

function response(child: ChildProcess, id: string) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`API fixture timed out: ${id}`)), 12_000);
    function finish(error?: Error) {
      clearTimeout(timer);
      child.off('message', message);
      child.off('exit', exit);
      child.off('error', finish);
      if (error) reject(error);
      else resolve();
    }
    function message(value: { id: string; error?: string }) {
      if (value.id === id) finish(value.error ? new Error(value.error) : undefined);
    }
    function exit(code: number | null) { finish(new Error(`API fixture exited: ${code}`)); }
    child.on('message', message);
    child.once('exit', exit);
    child.once('error', finish);
  });
}

async function control(action: string, fields?: Record<string, string>) {
  if (!api?.connected) throw new Error('API fixture unavailable');
  const id = randomUUID();
  const result = response(api, id);
  api.send({ id, action, ...fields });
  await result;
}

async function stopApi() {
  const child = api;
  if (!child?.connected) return;
  const exited = once(child, 'exit');
  const timer = setTimeout(() => child.kill(), 15_000);
  try {
    await control('stop');
    await exited;
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill();
    api = undefined;
  }
}

test.beforeAll(async () => {
  settings = config();
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString: settings.databaseUrl }, { schema: 'block12' }) });
  storage = createStorage(settings.s3);
  await db.$connect();
  await storage.init();
  await launchApi();
});

test.afterAll(async () => {
  await stopApi();
  await db?.$disconnect();
  storage?.close();
});

const roomNav = (page: Page, room: string) => page.getByRole('navigation').getByRole('button', { name: room });
const editor = (page: Page) => page.getByRole('textbox', { name: 'Nội dung tin nhắn' });
const composer = (page: Page) => page.getByRole('region', { name: /^Soạn tin/ });
const committed = (page: Page, value: string) => page.locator('article').filter({ hasText: value });

async function ready(page: Page) {
  await expect(page.getByText('Đã kết nối', { exact: true })).toBeVisible();
}

async function enter(page: Page, name: string, room = 'chung') {
  await page.goto('/');
  await page.getByLabel('Tên hiển thị').fill(name);
  await page.getByLabel('Phòng', { exact: true }).selectOption(room);
  await page.getByRole('button', { name: 'Vào phòng' }).click();
  await ready(page);
}

async function sendText(page: Page, value: string) {
  await editor(page).fill(value);
  await page.getByRole('button', { name: 'Gửi tin' }).click();
  await expect(committed(page, value)).toHaveCount(1);
  await expect(composer(page).getByText('Đã gửi', { exact: true })).toBeVisible();
}

function address(path: string) {
  return `http://127.0.0.1:${settings.port}${path}`;
}

async function newCookie() {
  const response = await fetch(address('/api/session'), { method: 'POST', headers: { Origin: settings.origin } });
  expect(response.status).toBe(204);
  return response.headers.get('set-cookie')!.split(';')[0];
}

async function wire(cookie: string) {
  const socket = new WebSocket(address('/ws').replace(/^http/, 'ws'), {
    origin: settings.origin, headers: { Cookie: cookie },
  });
  let match: ((value: ServerEvent) => void) | undefined;
  socket.on('message', data => match?.(JSON.parse(data.toString()) as ServerEvent));
  await new Promise<void>((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  return {
    socket,
    async exchange(event: ClientEvent, predicate: (value: ServerEvent) => boolean) {
      return new Promise<ServerEvent>((resolve, reject) => {
        const timer = setTimeout(() => {
          match = undefined;
          reject(new Error(`No response for ${event.type}`));
        }, 12_000);
        match = reply => {
          if (!predicate(reply)) return;
          clearTimeout(timer);
          match = undefined;
          resolve(reply);
        };
        socket.send(JSON.stringify(event));
      });
    },
  };
}

async function join(w: Awaited<ReturnType<typeof wire>>, roomId: string, displayName: string) {
  const requestId = randomUUID();
  const result = await w.exchange({ type: 'room.join', requestId, roomId, displayName },
    frame => 'requestId' in frame && frame.requestId === requestId);
  if (result.type !== 'room.joined') throw new Error(JSON.stringify(result));
  return result;
}

function rawMessage(w: Awaited<ReturnType<typeof wire>>, joinId: string, html: string, clientMessageId = randomUUID(), uploadId?: string) {
  return w.exchange({ type: 'message.send', joinId, clientMessageId, html, uploadId },
    frame => frame.type === 'message.ack' && frame.message.clientMessageId === clientMessageId
      || frame.type === 'error' && frame.clientMessageId === clientMessageId);
}

test('ba tab, đổi phòng khi đang tải lịch sử, lưu HTML và ảnh qua tải lại', async ({ context }) => {
  const [a, b, c] = await Promise.all([context.newPage(), context.newPage(), context.newPage()]);
  await Promise.all([enter(a, `An ${stamp}`), enter(b, `Bình ${stamp}`), enter(c, `Chi ${stamp}`, 'hoc-tap')]);
  const common = `Phòng chung ${stamp}`;
  await sendText(a, common);
  await expect(committed(b, common)).toBeVisible();
  await expect(committed(c, common)).toHaveCount(0);
  const fromB = `Bình trả lời ${stamp}`;
  await sendText(b, fromB);
  await expect(committed(a, fromB)).toBeVisible();
  const study = `Góc học tập ${stamp}`;
  await sendText(c, study);
  await expect(committed(a, study)).toHaveCount(0);

  let letHistoryThrough!: () => void;
  let historyStarted!: () => void;
  const blocked = new Promise<void>(resolve => { letHistoryThrough = resolve; });
  const started = new Promise<void>(resolve => { historyStarted = resolve; });
  await c.route('**/api/rooms/chung/history*', async route => {
    historyStarted();
    await blocked;
    await route.continue().catch(() => undefined);
  }, { times: 1 });
  await roomNav(c, 'Phòng chung').click();
  await started;
  const during = `Tin đến khi đổi phòng ${stamp}`;
  await sendText(a, during);
  await roomNav(c, 'Góc học tập').click();
  letHistoryThrough();
  await ready(c);
  await expect(committed(c, during)).toHaveCount(0);
  await expect(committed(c, study)).toBeVisible();
  await roomNav(c, 'Phòng chung').click();
  await ready(c);
  await expect(committed(c, during)).toHaveCount(1);

  const png = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#29554a' } }).png().toBuffer();
  const photo = `Ảnh kèm chữ đậm ${stamp}`;
  await editor(a).click();
  await composer(a).getByRole('button', { name: 'Đậm', exact: true }).click();
  await a.keyboard.insertText(photo);
  await composer(a).locator('input[type=file]').setInputFiles({ name: 'scene.png', mimeType: 'image/png', buffer: png });
  await a.getByRole('button', { name: 'Gửi tin' }).click();
  const message = committed(b, photo);
  await expect(message.locator('.rich-text strong')).toHaveText(photo);
  const attachment = message.getByRole('img', { name: 'Ảnh đính kèm' });
  await expect(attachment).toBeVisible();
  await expect.poll(() => attachment.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(1600);

  const row = await db.message.findFirstOrThrow({ where: { html: `<p><strong>${photo}</strong></p>` }, include: { image: true } });
  await expect(message).toHaveAttribute('data-seq', String(row.seq));
  expect(row.roomId).toBe('chung');
  expect(row.image?.status).toBe('ATTACHED');
  const bytes = await storage.get(row.image!.objectKey);
  const image = await sharp(bytes).metadata();
  expect([image.format, image.width, image.height, image.exif]).toEqual(['webp', 1600, 800, undefined]);
  const publicObject = await fetch(`${settings.s3.endpoint}/${settings.s3.bucket}/${row.image!.objectKey}`);
  expect(publicObject.status).toBe(403);
  await b.reload();
  await ready(b);
  await expect(committed(b, common)).toBeVisible();
  await expect(committed(b, photo).getByRole('img', { name: 'Ảnh đính kèm' })).toBeVisible();

  const cookie = await newCookie();
  const other = await wire(cookie);
  const studyGrant = await join(other, 'hoc-tap', 'Other');
  const invalid = await fetch(address(`/api/rooms/chung/images/${row.image!.id}`), {
    headers: { Cookie: cookie, 'X-Join-Id': studyGrant.joinId },
  });
  expect(invalid.status).toBe(403);
  const grant = await join(other, 'chung', 'Other');
  const otherCookie = await newCookie();
  expect((await fetch(address('/api/rooms/chung/history'), {
    headers: { Cookie: otherCookie, 'X-Join-Id': grant.joinId },
  })).status).toBe(403);
  expect((await fetch(address('/api/rooms/hoc-tap/history'), {
    headers: { Cookie: cookie, 'X-Join-Id': studyGrant.joinId },
  })).status).toBe(403);
  other.socket.close();
});

test('lỗi ghi DB không phát, mất xác nhận sau commit và gửi lại cùng UUID', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  const ids: string[] = [];
  a.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    if (typeof payload !== 'string') return;
    const event = JSON.parse(payload) as ClientEvent;
    if (event.type === 'message.send') ids.push(event.clientMessageId);
  }));
  await enter(a, `Linh ${stamp}`);
  await enter(b, `Minh ${stamp}`);
  const dbError = `Rollback ${stamp}`;
  const trigger = `e2e_${stamp.replaceAll('-', '')}`;
  const previous = await db.room.findUniqueOrThrow({ where: { id: 'chung' } });
  await db.$executeRawUnsafe(`CREATE FUNCTION block12.${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.html = '<p>${dbError}</p>' THEN RAISE EXCEPTION 'e2e insert failure'; END IF; RETURN NEW; END; $$`);
  try {
    await db.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE INSERT ON block12."Message"
      FOR EACH ROW EXECUTE FUNCTION block12.${trigger}()`);
    await editor(a).fill(dbError);
    await a.getByRole('button', { name: 'Gửi tin' }).click();
    await expect(composer(a).getByRole('button', { name: 'Thử lại', exact: true })).toBeVisible();
    expect(await db.message.count({ where: { html: `<p>${dbError}</p>` } })).toBe(0);
    expect((await db.room.findUniqueOrThrow({ where: { id: 'chung' } })).lastSeq).toBe(previous.lastSeq);
    await expect(committed(b, dbError)).toHaveCount(0);
  } finally {
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${trigger} ON block12."Message"`);
    await db.$executeRawUnsafe(`DROP FUNCTION block12.${trigger}()`);
  }
  await composer(a).getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(committed(b, dbError)).toHaveCount(1);
  await expect(composer(a).getByText('Đã gửi', { exact: true })).toBeVisible();
  expect(ids[0]).toBe(ids[1]);

  const afterCommit = `Commit trước xác nhận ${stamp}`;
  await control('dropAck');
  await editor(a).fill(afterCommit);
  await a.getByRole('button', { name: 'Gửi tin' }).click();
  await expect(committed(b, afterCommit)).toHaveCount(1);
  await ready(a);
  const retry = composer(a).getByRole('button', { name: 'Thử lại', exact: true });
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(composer(a).getByText('Đã gửi', { exact: true })).toBeVisible();
  expect(ids).toHaveLength(4);
  expect(ids[2]).toMatch(/^[0-9a-f-]{36}$/);
  expect(ids[2]).toBe(ids[3]);
  expect(await db.message.count({ where: { clientMessageId: ids[2] } })).toBe(1);
  await expect(committed(a, afterCommit)).toHaveCount(1);
  await expect(committed(b, afterCommit)).toHaveCount(1);
});

test('bộ phát quét tin đã commit và hai socket gửi cùng UUID chỉ tạo một tin', async ({ page }) => {
  await enter(page, `Đọc bộ phát ${stamp}`);
  const missing = `Phát theo lượt quét ${stamp}`;
  await control('saveWithoutNotify', {
    html: `<p>${missing}</p>`, sessionId: randomUUID(), clientMessageId: randomUUID(),
  });
  await expect(committed(page, missing)).toHaveCount(1);
  const cookie = await newCookie();
  const [left, right] = await Promise.all([wire(cookie), wire(cookie)]);
  try {
    const [a, b] = await Promise.all([join(left, 'chung', 'Hai socket'), join(right, 'chung', 'Hai socket')]);
    const id = randomUUID();
    const value = `Gửi song song ${stamp}`;
    const [first, second] = await Promise.all([
      rawMessage(left, a.joinId, `<p>${value}</p>`, id),
      rawMessage(right, b.joinId, `<p>${value}</p>`, id),
    ]);
    expect(first.type).toBe('message.ack');
    expect(second.type).toBe('message.ack');
    if (first.type === 'message.ack' && second.type === 'message.ack') expect(first.message).toEqual(second.message);
    expect(await db.message.count({ where: { clientMessageId: id } })).toBe(1);
    await expect(committed(page, value)).toHaveCount(1);
  } finally {
    left.socket.close();
    right.socket.close();
  }
});

test('đọc bù hơn 50 tin, lịch sử cursor và khởi động lại API', async ({ context, browser }) => {
  const recipient = await browser.newContext();
  const a = await recipient.newPage();
  const b = await context.newPage();
  try {
    await enter(a, `Người đọc ${stamp}`);
    await enter(b, `Bắt đầu ${stamp}`);
    const marker = `Mốc liên tục ${stamp}`;
    await sendText(b, marker);
    await expect(committed(a, marker)).toBeVisible();
    await recipient.setOffline(true);
    await expect(a.getByText('Mất kết nối', { exact: true }).first()).toBeVisible();
    const w = await wire(await newCookie());
    try {
      const grant = await join(w, 'chung', `Nguồn ${stamp}`);
      const payloads = Array.from({ length: 54 }, (_, i) => `Bù ${String(i).padStart(2, '0')} ${stamp}`);
      for (const value of payloads) {
        expect((await rawMessage(w, grant.joinId, `<p>${value}</p>`)).type).toBe('message.ack');
      }
      await recipient.setOffline(false);
      await ready(a);
      await expect(a.locator('article').filter({ hasText: new RegExp(`Bù \\d{2} ${stamp}`) })).toHaveCount(54);
      const after = `Sau khi API chạy lại ${stamp}`;
      const oldPid = api!.pid;
      await stopApi();
      await expect(a.getByText('Mất kết nối', { exact: true }).first()).toBeVisible();
      await launchApi();
      expect(api!.pid).not.toBe(oldPid);
      await Promise.all([ready(a), ready(b)]);
      await sendText(b, after);
      await expect(committed(a, after)).toHaveCount(1);
      await a.reload();
      await ready(a);
      await expect(a.locator('article')).toHaveCount(50);
      await expect(committed(a, marker)).toHaveCount(0);
      await a.getByRole('button', { name: 'Tải tin cũ' }).click();
      await expect(committed(a, marker)).toBeVisible();
      await expect(committed(a, after)).toHaveCount(1);
    } finally {
      w.socket.close();
    }
  } finally {
    await recipient.close();
  }
});

test('lọc HTML ở server, từ chối UUID đổi nội dung/phòng và file giả hoặc hỏng', async ({ context }) => {
  const a = await context.newPage();
  await enter(a, `Hiển thị ${stamp}`);
  const cookie = await newCookie();
  const w = await wire(cookie);
  try {
    const name = `<img src=x> ${stamp}`;
    const grant = await join(w, 'chung', name);
    const id = randomUUID();
    const html = `<p style="color:red" onclick="alert(1)">Lọc ${stamp}<script>off</script><a href="javascript:alert(1)">chặn</a><a href="https://example.com">giữ</a><img src=x></p>`;
    const first = await rawMessage(w, grant.joinId, html, id);
    expect(first.type).toBe('message.ack');
    const repeated = await rawMessage(w, grant.joinId, html, id);
    expect(repeated).toEqual(first);
    const changed = await rawMessage(w, grant.joinId, html.replace('color:red', 'color:blue'), id);
    expect(changed).toMatchObject({ type: 'error', code: 'ID_CONFLICT' });
    const newName = await join(w, 'chung', 'Tên tạm khác');
    expect(await rawMessage(w, newName.joinId, html, id)).toMatchObject({
      type: 'message.ack', message: { displayName: name },
    });
    const grantForUploads = await join(w, 'chung', name);
    const message = committed(a, `Lọc ${stamp}`);
    await expect(message.locator('header strong')).toHaveText(name);
    await expect(message.locator('img, script, [onclick], [style]')).toHaveCount(0);
    await expect(message.getByText('chặn')).not.toHaveAttribute('href', /.+/);
    await expect(message.getByRole('link', { name: 'giữ' })).toHaveAttribute('href', 'https://example.com');
    const row = await db.message.findFirstOrThrow({ where: { clientMessageId: id } });
    expect(row.html).toBe(`<p>Lọc ${stamp}<a>chặn</a><a href="https://example.com">giữ</a></p>`);
    expect(await rawMessage(w, grantForUploads.joinId, '<p>&nbsp;</p>')).toMatchObject({ code: 'EMPTY_MESSAGE' });

    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#123456' } }).png().toBuffer();
    for (const bytes of [Buffer.from('fake PNG'), png.subarray(0, 30)]) {
      const body = new FormData();
      body.set('image', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'demo.png');
      const response = await fetch(address('/api/rooms/chung/uploads'), {
        method: 'POST', headers: { Cookie: cookie, Origin: settings.origin, 'X-Join-Id': grantForUploads.joinId }, body,
      });
      expect(response.status).toBe(415);
    }
    const other = await join(w, 'hoc-tap', name);
    expect(await rawMessage(w, other.joinId, html, id)).toMatchObject({ type: 'error', code: 'ID_CONFLICT' });
    expect(await db.message.count({ where: { clientMessageId: id } })).toBe(1);
  } finally {
    w.socket.close();
  }
});

test('lỗi tải ảnh giữ bản nháp và file, worker chỉ xóa ảnh bỏ dở đã hết hạn', async ({ page }) => {
  await enter(page, `Ảnh ${stamp}`);
  const draft = `Giữ bản nháp ${stamp}`;
  const buffer = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#548c68' } }).jpeg().toBuffer();
  await editor(page).fill(draft);
  await composer(page).locator('input[type=file]').setInputFiles({ name: 'keep.jpeg', mimeType: 'image/jpeg', buffer });
  await control('failPut');
  await page.getByRole('button', { name: 'Gửi tin' }).click();
  await expect(composer(page).getByRole('alert')).toBeVisible();
  await expect(editor(page)).toHaveText(draft);
  await expect(composer(page).getByText('keep.jpeg')).toBeVisible();
  await composer(page).getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(committed(page, draft).getByRole('img', { name: 'Ảnh đính kèm' })).toBeVisible();
  const attached = await db.message.findFirstOrThrow({ where: { html: `<p>${draft}</p>` }, include: { image: true } });

  const cookie = await newCookie();
  const w = await wire(cookie);
  try {
    const grant = await join(w, 'chung', 'Dọn ảnh');
    const body = new FormData();
    body.set('image', new Blob([new Uint8Array(buffer)], { type: 'image/jpeg' }), 'orphan.jpeg');
    const response = await fetch(address('/api/rooms/chung/uploads'), {
      method: 'POST', headers: { Cookie: cookie, Origin: settings.origin, 'X-Join-Id': grant.joinId }, body,
    });
    expect(response.status).toBe(201);
    const data = await response.json() as { id: string };
    const orphan = await db.upload.findUniqueOrThrow({ where: { id: data.id } });
    expect(orphan.expiresAt.getTime() - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect((await storage.get(orphan.objectKey)).length).toBeGreaterThan(0);
    expect((await fetch(address(`/api/rooms/chung/images/${data.id}`), {
      headers: { Cookie: cookie, 'X-Join-Id': grant.joinId },
    })).status).toBe(404);
    const outsider = await wire(await newCookie());
    try {
      const outsideGrant = await join(outsider, 'chung', 'Phiên khác');
      expect(await rawMessage(outsider, outsideGrant.joinId, '', randomUUID(), data.id)).toMatchObject({ code: 'INVALID_UPLOAD' });
    } finally {
      outsider.socket.close();
    }
    const study = await join(w, 'hoc-tap', 'Dọn ảnh');
    expect(await rawMessage(w, study.joinId, '', randomUUID(), data.id)).toMatchObject({ code: 'INVALID_UPLOAD' });
    await db.upload.update({ where: { id: data.id }, data: { expiresAt: new Date(0) } });
    await db.upload.update({ where: { id: attached.image!.id }, data: { expiresAt: new Date(0) } });
    await control('failDelete');
    await control('sweep');
    expect((await db.upload.findUniqueOrThrow({ where: { id: data.id } })).status).toBe('DELETING');
    await control('sweep');
    expect(await db.upload.findUnique({ where: { id: data.id } })).toBeNull();
    await expect(storage.get(orphan.objectKey)).rejects.toMatchObject({ $metadata: { httpStatusCode: 404 } });
    expect((await storage.get(attached.image!.objectKey)).length).toBeGreaterThan(0);
  } finally {
    w.socket.close();
  }
});
