import { createHash } from 'node:crypto';
import type { PrismaClient, Prisma } from './generated/prisma/client.js';
import { cleanHtml, hasText } from '../shared/content.js';
import type { DraftSend, Message } from '../shared/protocol.js';
import { AppError } from './errors.js';

export const PAGE_SIZE = 50;
export const messageInclude = { image: true } as const;
type Record = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

export function wireMessage(record: Record): Message {
  const { roomId, seq, clientMessageId, displayName, html, createdAt, image } = record;
  return {
    roomId, seq, clientMessageId, displayName, html, createdAt: createdAt.toISOString(),
    image: image ? { id: image.id, width: image.width, height: image.height } : null,
  };
}

export async function saveMessage(
  db: PrismaClient, sessionId: string, roomId: string, displayName: string, input: DraftSend,
) {
  const html = cleanHtml(input.html);
  const id = input.clientMessageId.toLowerCase();
  const uploadId = input.uploadId?.toLowerCase();
  // Compare the original payload so even a change removed by the sanitizer is rejected.
  const requestHash = createHash('sha256')
    .update(JSON.stringify([roomId, input.html, uploadId ?? null])).digest('hex');
  const where = { sessionId_clientMessageId: { sessionId, clientMessageId: id } };
  const assertSame = (previous: Record) => {
    if (previous.requestHash !== requestHash) {
      throw new AppError(409, 'ID_CONFLICT', 'Mã gửi đã được dùng cho nội dung hoặc phòng khác.');
    }
    return wireMessage(previous);
  };
  try {
    return await db.$transaction(async tx => {
      const existing = await tx.message.findUnique({ where, include: messageInclude });
      if (existing) return assertSame(existing);
      if (!uploadId && !hasText(html)) throw new AppError(422, 'EMPTY_MESSAGE', 'Tin nhắn cần có nội dung hoặc ảnh.');

      const room = await tx.room.update({
        where: { id: roomId }, data: { lastSeq: { increment: 1 } }, select: { lastSeq: true },
      });
      const message = await tx.message.create({
        data: { roomId, seq: room.lastSeq, sessionId, clientMessageId: id, displayName, html, requestHash },
      });
      if (uploadId) {
        const attachment = await tx.upload.updateMany({
          where: { id: uploadId, sessionId, roomId, status: 'READY', expiresAt: { gt: new Date() } },
          data: { status: 'ATTACHED', messageId: message.id },
        });
        if (attachment.count !== 1) throw new AppError(409, 'INVALID_UPLOAD', 'Ảnh không thể đính kèm. Hãy chọn và tải lại ảnh.');
      }
      return wireMessage(await tx.message.findUniqueOrThrow({ where, include: messageInclude }));
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      const existing = await db.message.findUnique({ where, include: messageInclude });
      if (existing) return assertSame(existing);
    }
    throw error;
  }
}
