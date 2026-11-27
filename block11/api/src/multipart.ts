import { Transform, type Writable } from 'node:stream';
import multer from 'multer';
import type { Request, Response } from 'express';
import { AppError } from './domain.js';
import {BoundedMemoryStorage, type ReceivedPhoto} from './upload-storage.js';

export function multipart(maxFileBytes: number, maxRequestBytes: number) {
  const options: multer.Options & {streamHandler: (req: Request, parser: Writable) => void} = {
    // Do not set Multer's fileSize: it aborts the entire batch on overflow.
    // The storage engine enforces the per-file cap; the meter caps all bytes.
    storage: new BoundedMemoryStorage(maxFileBytes), limits: {files: 5, fields: 1, fieldSize: 8192, parts: 6, fieldNameSize: 100},
    streamHandler(req, parser) {
      let bytes = 0;
      // Multer 2.5's streamHandler lets us bound actual bytes before buffering,
      // including chunked bodies and multipart overhead, without replacing req.
      const meter = new Transform({transform(chunk, _encoding, cb) {
        bytes += chunk.length;
        cb(bytes > maxRequestBytes ? new AppError(413, 'REQUEST_TOO_LARGE', 'Tổng dữ liệu upload vượt giới hạn.') : null, bytes > maxRequestBytes ? undefined : chunk);
      }});
      meter.on('error', error => parser.destroy(error));
      parser.once('close', () => {req.unpipe(meter); meter.destroy(); if (!req.complete) req.resume();});
      req.pipe(meter).pipe(parser);
    }
  };
  const receive = multer(options).array('photos', 5);
  return (req: Request, res: Response) => new Promise<{files: ReceivedPhoto[]; metadata: unknown}>((resolve, reject) => {
    if (!req.is('multipart/form-data')) return reject(new AppError(400, 'INVALID_MULTIPART', 'Yêu cầu phải là multipart/form-data.'));
    const declared = Number(req.headers['content-length']);
    if (declared > maxRequestBytes) return reject(new AppError(413, 'REQUEST_TOO_LARGE', 'Tổng dữ liệu upload vượt giới hạn.'));
    receive(req, res, error => {
      if (error) {reject(error); return;}
      const files = req.files as ReceivedPhoto[] | undefined;
      if (!files?.length) return reject(new AppError(400, 'NO_FILES', 'Chọn từ 1 đến 5 ảnh.'));
      let metadata: unknown;
      try { metadata = JSON.parse(req.body?.metadata ?? 'null'); }
      catch { return reject(new AppError(400, 'INVALID_METADATA', 'Metadata không hợp lệ.')); }
      resolve({files, metadata});
    });
  });
}
