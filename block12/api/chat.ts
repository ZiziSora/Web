import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import express, { type ErrorRequestHandler, type Request } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { PrismaClient } from './generated/prisma/client.js';
import type { DraftSend, History, ServerEvent } from '../shared/protocol.js';
import { AppError, publicError } from './errors.js';
import { MAX_IMAGE_BYTES } from './images.js';
import { messageInclude, PAGE_SIZE, saveMessage, wireMessage } from './messages.js';
import { sessions, uuid } from './session.js';
import type { Storage } from './storage.js';
import { uploads } from './uploads.js';

interface Grant {
  id: string;
  sessionId: string;
  roomId: string;
  displayName: string;
  watermark: number;
  delivered: number;
}

interface Peer {
  ws: WebSocket;
  sessionId: string;
  sessionValid: () => boolean;
  grant?: Grant;
  alive: boolean;
}

function cursor(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,10}$/.test(value) || Number(value) > 2_147_483_647) {
    throw new AppError(400, 'INVALID_CURSOR', 'Cursor không hợp lệ.');
  }
  return Number(value);
}

function frame(raw: RawData) {
  let input: unknown;
  try {
    input = JSON.parse(raw.toString());
  } catch {
    throw new AppError(400, 'INVALID_FRAME', 'Gói WebSocket không hợp lệ.');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError(400, 'INVALID_FRAME', 'Gói WebSocket không hợp lệ.');
  }
  return input as Record<string, unknown>;
}

type Acknowledge = (socket: WebSocket, event: ServerEvent) => void;
function send(socket: WebSocket, event: ServerEvent) {
  if (socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 512 * 1024) {
    socket.terminate();
    return;
  }
  socket.send(JSON.stringify(event));
}

export function createChat({ db, storage, secret, origin, acknowledge = send }: {
  db: PrismaClient;
  storage: Storage;
  secret: string;
  origin: string;
  acknowledge?: Acknowledge;
}) {
  const app = express();
  const server = createServer(app);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const session = sessions(secret, origin.startsWith('https:'));
  const peers = new Set<Peer>();
  const grants = new Map<string, Peer>();
  const activeQueues = new Set<Promise<void>>();
  const images = uploads(db, storage);
  let pump: Promise<void> | undefined;
  let needsPump = false;
  let stopping = false;

  function revoke(peer: Peer) {
    if (peer.grant) grants.delete(peer.grant.id);
    peer.grant = undefined;
  }

  function drain() {
    if (stopping) return Promise.resolve();
    needsPump = true;
    if (pump) return pump;
    pump = (async () => {
      while (needsPump && !stopping) {
        needsPump = false;
        for (const peer of peers) {
          const grant = peer.grant;
          if (!grant || !peer.sessionValid() || peer.ws.readyState !== WebSocket.OPEN) continue;
          const rows = await db.message.findMany({
            where: { roomId: grant.roomId, seq: { gt: grant.delivered } },
            orderBy: { seq: 'asc' }, take: PAGE_SIZE, include: messageInclude,
          });
          if (peer.grant !== grant || peer.ws.readyState !== WebSocket.OPEN || stopping) continue;
          for (const row of rows) {
            send(peer.ws, { type: 'message.created', joinId: grant.id, message: wireMessage(row) });
            grant.delivered = row.seq;
          }
          if (rows.length === PAGE_SIZE) needsPump = true;
        }
      }
    })().catch(error => {
      publicError(error);
    }).finally(() => { pump = undefined; });
    return pump;
  }

  function seated(request: Request) {
    const id = request.get('X-Join-Id');
    const peer = id && grants.get(id);
    if (!peer || !peer.grant || !peer.sessionValid() || peer.ws.readyState !== WebSocket.OPEN ||
        peer.grant.roomId !== request.params.roomId || peer.sessionId !== session.read(request)) {
      throw new AppError(403, 'INVALID_JOIN', 'Lượt tham gia đã hết hiệu lực hoặc không đúng phòng.');
    }
    return peer.grant;
  }

  app.disable('x-powered-by');
  app.use('/api', helmet({ contentSecurityPolicy: false }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if ((req.method !== 'GET' && req.method !== 'HEAD' && req.get('Origin') !== origin) ||
        (req.get('Origin') && req.get('Origin') !== origin)) {
      next(new AppError(403, 'INVALID_ORIGIN', 'Nguồn yêu cầu không hợp lệ.'));
      return;
    }
    next();
  });
  app.post('/api/session', (req, res) => {
    if (!session.read(req)) res.set('Set-Cookie', session.issue());
    res.status(204).end();
  });
  app.get('/api/rooms', async (req, res) => {
    if (!session.read(req)) throw new AppError(401, 'NO_SESSION', 'Cần tạo phiên trước khi xem phòng.');
    res.json(await db.room.findMany({ select: { id: true, name: true }, orderBy: { id: 'asc' } }));
  });
  app.get('/api/rooms/:roomId/history', async (req, res) => {
    const grant = seated(req);
    const after = req.query.after === undefined ? undefined : cursor(req.query.after);
    const before = req.query.before === undefined ? undefined : cursor(req.query.before);
    if (after !== undefined && before !== undefined) {
      throw new AppError(400, 'INVALID_CURSOR', 'Chỉ dùng một cursor mỗi lần.');
    }
    const rows = await db.message.findMany({
      where: {
        roomId: grant.roomId,
        seq: { lte: grant.watermark, gt: after, lt: before },
      },
      orderBy: { seq: after === undefined ? 'desc' : 'asc' },
      take: PAGE_SIZE + 1, include: messageInclude,
    });
    seated(req);
    const more = rows.length > PAGE_SIZE;
    if (more) rows.pop();
    if (after === undefined) rows.reverse();
    const response: History = {
      messages: rows.map(wireMessage),
      nextAfter: after !== undefined && more ? rows.at(-1)!.seq : null,
      nextBefore: after === undefined && more ? rows[0].seq : null,
    };
    res.json(response);
  });

  const receiveImage = multer({
    limits: { fileSize: MAX_IMAGE_BYTES + 1, files: 1, fields: 0, parts: 2 },
  }).single('image');
  app.post('/api/rooms/:roomId/uploads', (req, _res, next) => {
    seated(req);
    next();
  }, receiveImage, async (req, res) => {
    const grant = seated(req);
    if (!req.file) throw new AppError(400, 'NO_IMAGE', 'Cần chọn một ảnh.');
    const image = await images.create(grant.sessionId, grant.roomId, req.file.buffer, () => { seated(req); });
    seated(req);
    res.status(201).json(image);
  });
  app.get('/api/rooms/:roomId/images/:id', async (req, res) => {
    const grant = seated(req);
    if (!uuid.test(req.params.id)) throw new AppError(404, 'IMAGE_NOT_FOUND', 'Không tìm thấy ảnh.');
    const image = await db.upload.findFirst({
      where: { id: req.params.id, roomId: grant.roomId, status: 'ATTACHED', messageId: { not: null } },
    });
    if (!image) throw new AppError(404, 'IMAGE_NOT_FOUND', 'Không tìm thấy ảnh.');
    const bytes = await storage.get(image.objectKey);
    seated(req);
    res.type('webp').send(Buffer.from(bytes));
  });
  app.use('/api', (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Không tìm thấy đường dẫn.')));
  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const failure = error instanceof multer.MulterError
      ? error.code === 'LIMIT_FILE_SIZE'
        ? new AppError(413, 'FILE_TOO_LARGE', 'Ảnh vượt quá 10 MiB.')
        : new AppError(400, 'INVALID_UPLOAD', 'Chỉ gửi một trường ảnh.')
      : publicError(error);
    res.status(failure.status).json({ code: failure.code, detail: failure.message });
  };
  app.use(handleError);

  server.on('upgrade', (request, socket, head) => {
    const sessionId = session.read(request);
    if (request.url !== '/ws' || request.headers.origin !== origin || !sessionId || stopping) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, ws => {
      const peer: Peer = { ws, sessionId, sessionValid: () => session.read(request) === sessionId, alive: true };
      peers.add(peer);
      let queue = Promise.resolve();
      let queued = 0;
      ws.on('close', () => { revoke(peer); peers.delete(peer); });
      ws.on('error', () => ws.terminate());
      ws.on('pong', () => { peer.alive = true; });
      ws.on('message', (raw, binary) => {
        if (++queued > 32) {
          ws.close(1008, 'Too many pending requests');
          return;
        }
        const work = queue.then(async () => {
          if (ws.readyState !== WebSocket.OPEN || !peer.sessionValid()) {
            ws.close(1008);
            return;
          }
          let input: Record<string, unknown> = {};
          try {
            if (binary) throw new AppError(400, 'INVALID_FRAME', 'Chỉ nhận gói JSON.');
            input = frame(raw);
            if (input.type === 'room.join') {
              revoke(peer);
              const { requestId, roomId, displayName } = input;
              if (typeof requestId !== 'string' || !uuid.test(requestId) || typeof roomId !== 'string' ||
                  typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 48 ||
                  /[\p{Cc}\p{Cf}]/u.test(displayName)) {
                throw new AppError(400, 'INVALID_JOIN', 'Kiểm tra tên hiển thị và phòng.');
              }
              const room = await db.room.findUnique({ where: { id: roomId } });
              if (!room) throw new AppError(404, 'ROOM_NOT_FOUND', 'Phòng không tồn tại.');
              if (ws.readyState !== WebSocket.OPEN) return;
              const grant: Grant = {
                id: randomUUID(), roomId, sessionId, displayName: displayName.trim(),
                watermark: room.lastSeq, delivered: room.lastSeq,
              };
              peer.grant = grant;
              grants.set(grant.id, peer);
              send(ws, { type: 'room.joined', requestId, roomId, joinId: grant.id, watermark: grant.watermark });
              void drain();
              return;
            }
            if (input.type !== 'message.send') throw new AppError(400, 'INVALID_FRAME', 'Loại sự kiện không hợp lệ.');
            const grant = peer.grant;
            if (!grant || input.joinId !== grant.id) throw new AppError(403, 'INVALID_JOIN', 'Lượt tham gia không còn hợp lệ.');
            const { clientMessageId, html, uploadId } = input;
            if (typeof clientMessageId !== 'string' || !uuid.test(clientMessageId) ||
                typeof html !== 'string' || Buffer.byteLength(html) > 16 * 1024 ||
                (uploadId !== undefined && (typeof uploadId !== 'string' || !uuid.test(uploadId)))) {
              throw new AppError(400, 'INVALID_MESSAGE', 'Nội dung không hợp lệ hoặc vượt quá 16 KiB.');
            }
            const draft: DraftSend = { clientMessageId, html, uploadId };
            const message = await saveMessage(db, sessionId, grant.roomId, grant.displayName, draft);
            try {
              acknowledge(ws, { type: 'message.ack', joinId: grant.id, message });
            } finally {
              void drain();
            }
          } catch (error) {
            const failure = publicError(error);
            send(ws, {
              type: 'error', code: failure.code, detail: failure.message,
              requestId: typeof input.requestId === 'string' ? input.requestId : undefined,
              joinId: typeof input.joinId === 'string' ? input.joinId : undefined,
              clientMessageId: typeof input.clientMessageId === 'string' ? input.clientMessageId : undefined,
            });
          }
        }).finally(() => { queued--; activeQueues.delete(work); });
        activeQueues.add(work);
        queue = work;
      });
    });
  });

  const sweep = () => { void images.sweep().catch(publicError); };
  const publishTimer = setInterval(() => { void drain(); }, 1000);
  const heartbeat = setInterval(() => {
    for (const peer of peers) {
      if (!peer.alive || !peer.sessionValid()) {
        revoke(peer);
        peer.ws.terminate();
      } else {
        peer.alive = false;
        peer.ws.ping();
      }
    }
  }, 15_000);
  const sweepTimer = setInterval(sweep, images.interval);
  server.once('listening', sweep);

  return {
    server,
    sweep: images.sweep,
    async close() {
      stopping = true;
      clearInterval(publishTimer);
      clearInterval(heartbeat);
      clearInterval(sweepTimer);
      for (const peer of peers) peer.ws.terminate();
      sockets.close();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      await Promise.all([pump, images.idle(), ...activeQueues]);
    },
  };
}
