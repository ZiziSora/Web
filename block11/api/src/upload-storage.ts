import {pipeline, Writable} from 'node:stream';
import type {Request} from 'express';
import type {StorageEngine} from 'multer';
import {AppError} from './domain.js';

export type ReceivedPhoto = Express.Multer.File & {uploadError?: AppError};

// A rejected file still occupies its original slot in req.files. Consume its
// remaining bytes without keeping them so Multer can parse subsequent parts.
export class BoundedMemoryStorage implements StorageEngine {
  constructor(private maxFileBytes: number) {}

  _handleFile(_req: Request, file: Express.Multer.File,
    callback: (error?: Error | null, info?: Partial<ReceivedPhoto>) => void) {
    let chunks: Buffer[] = [], bytes = 0, uploadError: AppError | undefined;
    const sink = new Writable({write: (chunk: Buffer, _encoding, next) => {
      bytes += chunk.length;
      if (!uploadError && bytes > this.maxFileBytes) {
        chunks = [];
        uploadError = new AppError(422, 'FILE_TOO_LARGE', 'Ảnh vượt giới hạn dung lượng cho phép.');
      }
      if (!uploadError) chunks.push(chunk);
      next();
    }});
    pipeline(file.stream, sink, error => {
      if (error) {chunks = []; callback(error); return;}
      const buffer = uploadError ? Buffer.alloc(0) : Buffer.concat(chunks, bytes);
      chunks = [];
      // Size rejection is a per-file result, not a middleware error. Stream or
      // multipart failures above still abort the request and trigger cleanup.
      callback(null, {buffer, size: bytes, uploadError});
    });
  }

  _removeFile(_req: Request, file: Express.Multer.File, callback: (error: Error | null) => void) {
    file.buffer = Buffer.alloc(0);
    callback(null);
  }
}
