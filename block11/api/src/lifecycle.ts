import { randomUUID } from 'node:crypto';
import type { Config } from './config.js';
import { AppError, type Operation, type Repository } from './domain.js';
import type { ObjectStorage } from './storage.js';
import { ImageProcessor } from './images.js';

export class PhotoService {
  constructor(private repo: Repository, private storage: ObjectStorage, private images: ImageProcessor, private config: Pick<Config, 'leaseMs'>) {}
  private operation(kind: string, photoId: string, keys: string[], due = false): Operation {
    return {id: randomUUID(), kind, photoId, keys, leaseOwner: randomUUID(), leaseUntil: new Date(due ? 0 : Date.now() + this.config.leaseMs), attempts: 0, createdAt: new Date()};
  }
  async upload(ownerId: string, buffer: Buffer, metadata: {title: string; alt: string}) {
    const processed = await this.images.process(buffer);
    const id = randomUUID();
    const variants = processed.variants.map(v => ({id: randomUUID(), photoId: id, key: `photos/${id}/${v.width}.webp`, format: 'webp', width: v.width, height: v.height, bytes: v.data.length, etag: v.etag}));
    const op = this.operation('upload', id, variants.map(v => v.key));
    await this.repo.createOperation(op);
    try {
      for (let i = 0; i < variants.length; i++) {
        if (!await this.repo.renew(op.id, op.leaseOwner, new Date(Date.now() + this.config.leaseMs))) throw new Error('Upload lease lost.');
        await this.storage.put(variants[i].key, processed.variants[i].data);
      }
      await this.repo.publish({id, ownerId, ...metadata, width: processed.width, height: processed.height, status: 'published', createdAt: new Date(), variants}, op.id, op.leaseOwner);
      return id;
    } catch {
      // A DB commit can succeed even when its acknowledgment is lost. Never delete
      // directly here: only a persisted, claimed operation authorizes cleanup.
      try { await this.repo.release(op.id, op.leaseOwner); await this.cleanup(); } catch { /* persistent operation remains retryable */ }
      throw new AppError(503, 'SAVE_FAILED', 'Chưa xác nhận được việc lưu ảnh. Hãy kiểm tra Ảnh của tôi trước khi gửi lại.');
    }
  }
  async remove(id: string, ownerId: string) {
    const photo = await this.repo.photo(id);
    if (!photo || photo.status !== 'published') throw new AppError(404, 'NOT_FOUND', 'Ảnh không tồn tại.');
    if (photo.ownerId !== ownerId) throw new AppError(403, 'FORBIDDEN', 'Bạn chỉ được xóa ảnh của mình.');
    const op = this.operation('delete', id, photo.variants.map(v => v.key), true);
    if (!await this.repo.hide(id, ownerId, op)) throw new AppError(404, 'NOT_FOUND', 'Ảnh đã được xóa.');
    // Hide is already durable. Cleanup failure must not turn deletion into failure.
    try { await this.cleanup(); } catch { /* periodic worker retries */ }
  }
  async cleanup(limit = 20) {
    let cleaned = 0, failed = 0;
    for (let i = 0; i < limit; i++) {
      const op = await this.repo.claimDue(randomUUID(), new Date(Date.now() + this.config.leaseMs));
      if (!op) break;
      try {
        for (const key of op.keys) {
          if (!await this.repo.renew(op.id, op.leaseOwner, new Date(Date.now() + this.config.leaseMs))) throw new Error('Cleanup lease lost.');
          await this.storage.delete(key);
        }
        await this.repo.finish(op);
        cleaned++;
      } catch {
        failed++;
        await this.repo.retry(op, new Date(Date.now() + Math.min(3_600_000, 30_000 * 2 ** Math.min(op.attempts, 7))));
      }
    }
    return {cleaned, failed};
  }
}
