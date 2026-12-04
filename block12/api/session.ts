import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

const COOKIE = 'block12_session';
const MAX_AGE = 60 * 60 * 24 * 30;
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sessions(secret: string, secure: boolean) {
  const sign = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
  return {
    read(request: IncomingMessage) {
      const value = request.headers.cookie?.split(';').map(part => part.trim())
        .find(part => part.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
      if (!value) return null;
      const [id, expiry, signature, extra] = value.split('.');
      if (extra !== undefined || !uuid.test(id) || !/^\d{10}$/.test(expiry) ||
          Number(expiry) <= Date.now() / 1000 || !/^[0-9a-f]{64}$/.test(signature)) return null;
      if (!timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(`${id}.${expiry}`), 'hex'))) return null;
      return id;
    },
    issue() {
      const value = `${randomUUID()}.${Math.floor(Date.now() / 1000) + MAX_AGE}`;
      return `${COOKIE}=${value}.${sign(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${MAX_AGE}${secure ? '; Secure' : ''}`;
    },
  };
}
