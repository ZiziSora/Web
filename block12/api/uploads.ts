import { randomUUID } from 'node:crypto';
import type { PrismaClient } from './generated/prisma/client.js';
import { convertImage } from './images.js';
import type { Storage } from './storage.js';

const TTL = 24 * 60 * 60 * 1000;
const SWEEP_INTERVAL = 5 * 60 * 1000;

export function uploads(db: PrismaClient, storage: Storage) {
  const active = new Set<string>();
  let running: Promise<void> | undefined;
  return {
    async create(sessionId: string, roomId: string, data: Buffer, authorize: () => void) {
      const image = await convertImage(data);
      authorize();
      const id = randomUUID();
      const objectKey = `images/${id}.webp`;
      const expiresAt = new Date(Date.now() + TTL);
      active.add(id);
      try {
        await db.upload.create({
          data: { id, sessionId, roomId, objectKey, expiresAt, width: image.width, height: image.height, bytes: image.data.length },
        });
        await storage.put(objectKey, image.data);
        authorize();
        await db.upload.update({ where: { id }, data: { status: 'READY' } });
        return { id, expiresAt: expiresAt.toISOString() };
      } finally {
        active.delete(id);
      }
    },
    sweep(now = new Date()) {
      if (running) return running;
      running = (async () => {
        let cursor: string | undefined;
        for (;;) {
          const candidates = await db.upload.findMany({
            where: {
              id: cursor ? { gt: cursor } : undefined,
              expiresAt: { lte: now },
              status: { in: ['WRITING', 'READY', 'DELETING'] },
            },
            orderBy: { id: 'asc' }, take: 100,
          });
          if (!candidates.length) break;
          // Use an id boundary independent of deleted rows.
          cursor = candidates.at(-1)!.id;
          for (const candidate of candidates) {
            if (active.has(candidate.id)) continue;
            const claim = await db.upload.updateMany({
              where: { id: candidate.id, status: candidate.status, messageId: null, expiresAt: { lte: now } },
              data: { status: 'DELETING' },
            });
            if (!claim.count) continue;
            try {
              await storage.remove(candidate.objectKey);
              await db.upload.deleteMany({ where: { id: candidate.id, status: 'DELETING' } });
            } catch {
              console.error('Dọn ảnh thất bại, sẽ thử lại ở lần quét tiếp theo.');
            }
          }
        }
      })().finally(() => { running = undefined; });
      return running;
    },
    idle: () => running,
    interval: SWEEP_INTERVAL,
  };
}
