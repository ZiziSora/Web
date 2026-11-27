import express, {type ErrorRequestHandler, type RequestHandler} from 'express';
import session from 'express-session';
import helmet from 'helmet';
import {rateLimit} from 'express-rate-limit';
import argon2 from 'argon2';
import multer from 'multer';
import {randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import type {Config} from './config.js';
import {AppError, serializePhoto, type Repository} from './domain.js';
import type {ObjectStorage} from './storage.js';
import {PhotoService} from './lifecycle.js';
import {ImageProcessor} from './images.js';
import {multipart} from './multipart.js';

declare module 'express-session' { interface SessionData {userId?: string; csrf?: string; absoluteExpiresAt?: number} }
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
function field(value: unknown, name: string, max: number, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) throw new AppError(422, 'VALIDATION', `${name} cần từ ${min} đến ${max} ký tự.`);
  return value.trim();
}
function metadata(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(422, 'INVALID_METADATA', 'Thiếu thông tin ảnh.');
  const record = value as Record<string, unknown>;
  return {title: field(record.title ?? '', 'Tiêu đề', 160, 0), alt: field(record.alt, 'Mô tả ảnh', 500)};
}
const pageOf = (value: unknown) => { const page = Number(value ?? 1); if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw new AppError(400, 'INVALID_PAGE', 'Trang không hợp lệ.'); return page; };
const publicUser = (user: {id: string; displayName: string; email: string}) => ({id: user.id, displayName: user.displayName, email: user.email});
export function createApp({config, repo, storage, sessionStore, disableRateLimit = false}: {config: Config; repo: Repository; storage: ObjectStorage; sessionStore: session.Store; disableRateLimit?: boolean}) {
  const app = express();
  const service = new PhotoService(repo, storage, new ImageProcessor(config.maxPixels, config.widths), config);
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops);
  app.set('etag', false);
  app.use(helmet({crossOriginResourcePolicy: {policy: 'same-origin'}}));
  app.use('/api', (_req, res, next) => {res.set('Cache-Control', 'no-store'); next();});
  app.use('/api', session({name: 'luma.sid', secret: config.secret, store: sessionStore, resave: false, saveUninitialized: false,
    cookie: {httpOnly: true, secure: config.production, sameSite: 'lax', maxAge: SESSION_MS}}));
  app.use('/api', (req, _res, next) => {
    if (req.session.absoluteExpiresAt && req.session.absoluteExpiresAt <= Date.now()) return req.session.regenerate(next);
    if (req.session.absoluteExpiresAt) req.session.cookie.maxAge = req.session.absoluteExpiresAt - Date.now();
    next();
  });
  app.use('/api', (req, _res, next) => {
    if (['GET','HEAD','OPTIONS'].includes(req.method)) return next();
    const received = req.get('X-CSRF-Token') ?? '';
    const expected = req.session.csrf ?? '';
    if (req.get('origin') !== config.origin || !expected || Buffer.byteLength(received) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(received), Buffer.from(expected)))
      return next(new AppError(403, 'CSRF', 'Phiên biểu mẫu hết hạn. Hãy tải lại trang.'));
    next();
  });
  app.use(express.json({limit: '16kb'}));
  const authLimit = rateLimit({windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => disableRateLimit,
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMIT', 'Thử quá nhiều lần. Vui lòng thử lại sau.'))});
  const requireLogin: RequestHandler = async (req, res, next) => {
    if (!req.session.userId) throw new AppError(401, 'UNAUTHORIZED', 'Đăng nhập để tiếp tục.');
    const user = await repo.userById(req.session.userId);
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Tài khoản không còn tồn tại.');
    res.locals.user = user;
    next();
  };
  async function login(req: express.Request, userId: string) {
    await new Promise<void>((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.userId = userId;
    req.session.csrf = randomBytes(32).toString('hex');
    req.session.absoluteExpiresAt = Date.now() + SESSION_MS;
    await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
  }
  app.get('/api/health', (_req, res) => res.json({ok: true, data: {service: 'luma'}}));
  app.get('/api/config', (_req, res) => res.json({ok: true, data: {maxFileBytes: config.maxFileBytes, maxFiles: 5, maxPixels: config.maxPixels}}));
  app.get('/api/auth/session', async (req, res) => {
    req.session.csrf ??= randomBytes(32).toString('hex');
    req.session.absoluteExpiresAt ??= Date.now() + SESSION_MS;
    const user = req.session.userId ? await repo.userById(req.session.userId) : null;
    res.json({ok: true, data: {user: user ? publicUser(user) : null, csrfToken: req.session.csrf}});
  });
  app.post('/api/auth/register', authLimit, async (req, res) => {
    const displayName = field(req.body?.displayName, 'Tên hiển thị', 60);
    const email = field(req.body?.email, 'Email', 254).toLowerCase();
    const password = req.body?.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(422, 'VALIDATION', 'Email không hợp lệ.');
    if (typeof password !== 'string' || password.length < 10 || password.length > 128) throw new AppError(422, 'VALIDATION', 'Mật khẩu cần 10–128 ký tự.');
    const passwordHash = await argon2.hash(password, {type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1});
    let user;
    try { user = await repo.createUser({id: randomUUID(), displayName, email, passwordHash, createdAt: new Date()}); }
    catch (error) { if ((error as {code?: string}).code === 'P2002') throw new AppError(409, 'EMAIL_EXISTS', 'Email đã được đăng ký.'); throw error; }
    await login(req, user.id);
    res.status(201).json({ok: true, data: {user: publicUser(user), csrfToken: req.session.csrf}});
  });
  // A fixed dummy hash keeps unknown-account verification on the same slow path.
  const dummyHash = argon2.hash(randomBytes(32), {type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1});
  app.post('/api/auth/login', authLimit, async (req, res) => {
    const email = field(req.body?.email, 'Email', 254).toLowerCase();
    if (typeof req.body?.password !== 'string' || req.body.password.length > 128) throw new AppError(401, 'INVALID_LOGIN', 'Email hoặc mật khẩu không đúng.');
    const user = await repo.userByEmail(email);
    const valid = await argon2.verify(user?.passwordHash ?? await dummyHash, req.body.password);
    if (!user || !valid) throw new AppError(401, 'INVALID_LOGIN', 'Email hoặc mật khẩu không đúng.');
    await login(req, user.id);
    res.json({ok: true, data: {user: publicUser(user), csrfToken: req.session.csrf}});
  });
  app.post('/api/auth/logout', async (req, res) => {
    await new Promise<void>((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
    res.clearCookie('luma.sid', {httpOnly: true, sameSite: 'lax', secure: config.production, path: '/'});
    res.json({ok: true, data: null});
  });
  app.get('/api/photos', async (req, res) => {
    const page = pageOf(req.query.page), data = await repo.list(page);
    res.json({ok: true, data: {...data, photos: data.photos.map(serializePhoto), page, pageSize: 24}});
  });
  app.get('/api/me/photos', requireLogin, async (req, res) => {
    const page = pageOf(req.query.page), data = await repo.list(page, res.locals.user.id);
    res.json({ok: true, data: {...data, photos: data.photos.map(serializePhoto), page, pageSize: 24}});
  });
  app.get('/api/photos/:id', async (req, res) => {
    const photo = await repo.photo(String(req.params.id));
    if (!photo || photo.status !== 'published') throw new AppError(404, 'NOT_FOUND', 'Ảnh không tồn tại hoặc đã được xóa.');
    res.json({ok: true, data: serializePhoto(photo)});
  });
  let activeUploads = 0;
  const receive = multipart(config.maxFileBytes, config.maxRequestBytes);
  app.post('/api/photos', requireLogin, async (req, res) => {
    if (activeUploads >= config.maxUploads) {res.set('Retry-After','10'); throw new AppError(429, 'UPLOAD_BUSY', 'Máy chủ đang bận. Vui lòng thử lại sau.');}
    activeUploads++;
    try {
      const {files, metadata: values} = await receive(req, res);
      if (!Array.isArray(values) || values.length !== files.length) throw new AppError(400, 'INVALID_METADATA', 'Mỗi ảnh cần một mục metadata tương ứng.');
      const results = [];
      for (let i = 0; i < files.length; i++) {
        if (res.destroyed) break;
        const file = files[i];
        try {
          const id = await service.upload(res.locals.user.id, file.buffer, metadata(values[i]));
          results.push({index: i, name: file.originalname, ok: true, photoId: id});
        } catch (error) {
          const e = error instanceof AppError ? error : new AppError(503, 'SAVE_FAILED', 'Không thể lưu ảnh. Vui lòng thử lại.');
          results.push({index: i, name: file.originalname, ok: false, error: {code: e.code, message: e.message}});
        } finally { file.buffer = Buffer.alloc(0); }
      }
      res.json({ok: true, data: {results}});
    } finally {activeUploads--;}
  });
  app.patch('/api/photos/:id', requireLogin, async (req, res) => {
    const photo = await repo.photo(String(req.params.id));
    if (!photo || photo.status !== 'published') throw new AppError(404, 'NOT_FOUND', 'Ảnh không tồn tại.');
    if (photo.ownerId !== res.locals.user.id) throw new AppError(403, 'FORBIDDEN', 'Bạn chỉ được sửa ảnh của mình.');
    if (!await repo.edit(photo.id, res.locals.user.id, metadata(req.body))) throw new AppError(404, 'NOT_FOUND', 'Ảnh đã được xóa.');
    const updated = await repo.photo(photo.id);
    if (!updated || updated.status !== 'published') throw new AppError(404, 'NOT_FOUND', 'Ảnh đã được xóa.');
    res.json({ok: true, data: serializePhoto(updated)});
  });
  app.delete('/api/photos/:id', requireLogin, async (req, res) => {
    await service.remove(String(req.params.id), res.locals.user.id);
    res.status(202).json({ok: true, data: {status: 'deleting'}});
  });
  app.get('/media/:id/:file', async (req, res) => {
    const photo = await repo.photo(req.params.id);
    const variant = photo?.status === 'published' ? photo.variants.find(v => `${v.width}.webp` === req.params.file) : null;
    if (!variant) throw new AppError(404, 'NOT_FOUND', 'Ảnh không tồn tại.');
    res.set({'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: variant.etag});
    const incoming = req.get('If-None-Match');
    if (incoming && (incoming === '*' || incoming.split(',').some(tag => tag.trim().replace(/^W\//,'') === variant.etag))) {res.status(304).end(); return;}
    let object;
    try {object = await storage.get(variant.key);} catch {throw new AppError(503, 'MEDIA_UNAVAILABLE', 'Chưa tải được ảnh. Vui lòng thử lại.');}
    res.set('Content-Length', String(variant.bytes));
    await pipeline(object.body, res);
  });
  app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Không tìm thấy nội dung.')));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) {res.destroy(); return;}
    let e: AppError;
    if (error instanceof AppError) e = error;
    else if (error instanceof multer.MulterError) e = new AppError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, error.code,
      error.code === 'LIMIT_FILE_SIZE' ? 'Có ảnh vượt giới hạn dung lượng. Không ảnh nào được lưu; hãy bỏ ảnh quá lớn và gửi lại.' : 'Chỉ nhận 1–5 ảnh và metadata hợp lệ. Không ảnh nào được lưu.');
    else if (error instanceof SyntaxError || /multipart|boundary|unexpected end of form/i.test(error?.message ?? '')) e = new AppError(400, 'INVALID_BODY', 'Dữ liệu gửi lên không hợp lệ.');
    else {console.error(JSON.stringify({event: 'request_error', type: error?.name ?? 'Error'})); e = new AppError(503, 'UNAVAILABLE', 'Dịch vụ tạm thời chưa sẵn sàng. Vui lòng thử lại.');}
    res.status(e.status).json({ok: false, error: {code: e.code, message: e.message}});
  };
  app.use(errors);
  return {app, service};
}
