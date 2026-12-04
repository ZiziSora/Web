import type { ClientEvent, DraftSend, History, Message, Room, ServerEvent } from '../shared/protocol.js';
import { request, roomUrl } from './api.js';

type Connection = 'connecting' | 'offline' | 'joining' | 'loading' | 'ready';
type Delivery = 'sending' | 'retry' | 'rejected';
interface Pending {
  draft: DraftSend;
  status: Delivery;
  detail?: string;
}
interface Cache {
  messages: Map<number, Message>;
  deferred: Map<number, Message>;
  continuous?: number;
  before: number | null;
  pending?: Pending;
  sentId?: string;
}
interface Join {
  requestId: string;
  roomId: string;
  controller: AbortController;
  joinId?: string;
  watermark?: number;
}

async function startSession() {
  const issue = () => request('/api/session', { method: 'POST', signal: AbortSignal.timeout(8000) });
  if (navigator.locks) await navigator.locks.request('block12.session', issue);
  else await issue();
}

export class ChatClient {
  rooms: Room[] = [];
  roomId = '';
  status: Connection = 'connecting';
  error = '';
  private readonly caches = new Map<string, Cache>();
  private socket?: WebSocket;
  private join?: Join;
  private reconnectTimer?: number;
  private ackTimer?: number;
  private joinTimer?: number;
  private stopped = false;
  private attempt = 0;
  private connecting = false;

  constructor(private readonly displayName: string, private readonly changed: () => void) {
    this.roomId = sessionStorage.getItem('block12.room') || '';
  }

  get grant() {
    return this.status === 'ready' ? this.join?.joinId : undefined;
  }

  get current() {
    return this.cache(this.roomId);
  }

  private cache(roomId: string) {
    let cache = this.caches.get(roomId);
    if (cache) return cache;
    cache = { messages: new Map(), deferred: new Map(), before: null };
    const saved = sessionStorage.getItem(`block12.pending.${roomId}`);
    if (saved) {
      try {
        cache.pending = { draft: JSON.parse(saved) as DraftSend, status: 'retry' };
      } catch {
        sessionStorage.removeItem(`block12.pending.${roomId}`);
      }
    }
    this.caches.set(roomId, cache);
    return cache;
  }

  private update() {
    if (!this.stopped) this.changed();
  }

  private emit(event: ClientEvent) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(event));
    return true;
  }

  start() {
    window.addEventListener('online', this.online);
    window.addEventListener('offline', this.offline);
    void this.connect();
  }

  stop() {
    this.stopped = true;
    window.removeEventListener('online', this.online);
    window.removeEventListener('offline', this.offline);
    clearTimeout(this.reconnectTimer);
    this.resetJoin();
    this.socket?.close();
  }

  private readonly online = () => {
    clearTimeout(this.reconnectTimer);
    void this.connect();
  };

  private readonly offline = () => {
    this.status = 'offline';
    this.resetJoin();
    this.socket?.close();
    this.update();
  };

  private resetJoin() {
    clearTimeout(this.joinTimer);
    clearTimeout(this.ackTimer);
    const previous = this.join;
    this.join = undefined;
    if (!previous) return;
    previous.controller.abort();
    const cache = this.cache(previous.roomId);
    cache.deferred.clear();
    if (cache.pending?.status === 'sending') cache.pending.status = 'retry';
  }

  private retryConnection() {
    if (this.stopped) return;
    this.resetJoin();
    this.status = 'offline';
    this.update();
    clearTimeout(this.reconnectTimer);
    const delay = Math.min(5000, 300 * 2 ** Math.min(5, this.attempt++));
    this.reconnectTimer = window.setTimeout(() => { void this.connect(); }, delay);
  }

  private async connect() {
    if (this.connecting || this.stopped || this.socket || !navigator.onLine) {
      if (!navigator.onLine && !this.stopped) this.retryConnection();
      return;
    }
    this.connecting = true;
    try {
      await startSession();
      const rooms = await request('/api/rooms', { signal: AbortSignal.timeout(8000) });
      if (this.stopped) return;
      this.rooms = await rooms.json() as Room[];
      if (this.stopped) return;
      if (!this.rooms.some(room => room.id === this.roomId)) this.roomId = this.rooms[0]?.id ?? '';
      const url = new URL('/ws', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(url);
      this.socket = socket;
      const handshakeTimeout = window.setTimeout(() => {
        if (socket.readyState === WebSocket.CONNECTING) socket.close();
      }, 8000);
      socket.onopen = () => {
        clearTimeout(handshakeTimeout);
        if (this.socket === socket && !this.stopped) this.select(this.roomId);
      };
      socket.onclose = () => {
        clearTimeout(handshakeTimeout);
        if (this.socket !== socket) return;
        this.socket = undefined;
        this.retryConnection();
      };
      socket.onmessage = event => {
        if (this.socket !== socket || this.stopped) return;
        this.receive(JSON.parse(event.data) as ServerEvent);
      };
      this.update();
    } catch {
      this.retryConnection();
    } finally {
      this.connecting = false;
    }
  }

  select(roomId: string) {
    if (!this.rooms.some(room => room.id === roomId)) return;
    this.resetJoin();
    this.roomId = roomId;
    sessionStorage.setItem('block12.room', roomId);
    const join: Join = { requestId: crypto.randomUUID(), roomId, controller: new AbortController() };
    this.join = join;
    this.error = '';
    this.status = this.emit({ type: 'room.join', requestId: join.requestId, roomId, displayName: this.displayName })
      ? 'joining' : 'offline';
    if (this.status === 'joining') {
      this.joinTimer = window.setTimeout(() => this.socket?.close(), 12_000);
    }
    this.update();
  }

  private receive(event: ServerEvent) {
    const join = this.join;
    if (!join) return;
    if (event.type === 'room.joined' && event.requestId === join.requestId && event.roomId === join.roomId) {
      clearTimeout(this.joinTimer);
      join.joinId = event.joinId;
      join.watermark = event.watermark;
      this.status = 'loading';
      this.update();
      void this.catchUp(join, event.watermark);
      return;
    }

    if (event.type === 'error' && event.requestId === join.requestId) {
      this.error = event.detail;
      this.socket?.close();
      this.update();
      return;
    }

    if (!join.joinId || event.joinId !== join.joinId) return;
    const cache = this.cache(join.roomId);
    if (event.type === 'error') {
      if (cache.pending?.draft.clientMessageId !== event.clientMessageId || !cache.pending) return;
      clearTimeout(this.ackTimer);
      const known = ['INVALID_UPLOAD', 'EMPTY_MESSAGE', 'ID_CONFLICT', 'INVALID_MESSAGE'].includes(event.code);
      cache.pending.status = known ? 'rejected' : 'retry';
      cache.pending.detail = event.detail;
    } else if (event.type === 'message.created' || event.type === 'message.ack') {
      if (event.message.roomId !== join.roomId) return;
      this.merge(cache, event.message);
      if (event.type === 'message.ack' && cache.pending?.draft.clientMessageId === event.message.clientMessageId) {
        clearTimeout(this.ackTimer);
        cache.sentId = event.message.clientMessageId;
        cache.pending = undefined;
        sessionStorage.removeItem(`block12.pending.${join.roomId}`);
      }
    }
    this.update();
  }

  private merge(cache: Cache, message: Message) {
    if (cache.continuous === undefined || message.seq > cache.continuous) {
      cache.deferred.set(message.seq, message);
      this.flush(cache);
    }
  }

  private flush(cache: Cache) {
    let seq = cache.continuous;
    if (seq === undefined) return;
    while (cache.deferred.has(seq + 1)) {
      seq++;
      cache.messages.set(seq, cache.deferred.get(seq)!);
      cache.deferred.delete(seq);
    }
    cache.continuous = seq;
  }

  private async history(join: Join, query: string) {
    const response = await request(`${roomUrl(join.roomId)}/history${query}`, {
      signal: AbortSignal.any([join.controller.signal, AbortSignal.timeout(10_000)]),
    }, join.joinId);
    return response.json() as Promise<History>;
  }

  private async catchUp(join: Join, watermark: number) {
    const cache = this.cache(join.roomId);
    try {
      if (cache.continuous === undefined) {
        const page = await this.history(join, '');
        if (join !== this.join) return;
        for (const message of page.messages) cache.messages.set(message.seq, message);
        cache.before = page.nextBefore;
        cache.continuous = watermark;
        for (const seq of cache.deferred.keys()) {
          if (seq <= watermark) cache.deferred.delete(seq);
        }
      } else {
        let after: number | null = cache.continuous;
        while (after !== null && after < watermark) {
          const page = await this.history(join, `?after=${after}`);
          if (join !== this.join) return;
          for (const message of page.messages) this.merge(cache, message);
          after = page.nextAfter;
        }
      }
      this.flush(cache);
      clearTimeout(this.joinTimer);
      this.attempt = 0;
      this.status = 'ready';
      this.update();
    } catch {
      if (join === this.join) this.socket?.close();
    }
  }

  async older() {
    const join = this.join;
    const cache = this.current;
    if (!join || !this.grant || cache.before === null) return;
    const page = await this.history(join, `?before=${cache.before}`);
    if (join !== this.join) return;
    for (const message of page.messages) cache.messages.set(message.seq, message);
    cache.before = page.nextBefore;
    this.update();
  }

  async upload(roomId: string, image: File) {
    const join = this.join;
    if (!join || roomId !== join.roomId || !this.grant) throw new Error('Kết nối lại để tải ảnh.');
    const body = new FormData();
    body.set('image', image);
    const response = await request(`${roomUrl(roomId)}/uploads`, {
      method: 'POST', body, signal: AbortSignal.any([join.controller.signal, AbortSignal.timeout(30_000)]),
    }, join.joinId);
    const value = await response.json() as { id: string };
    if (join !== this.join) throw new Error('Đã đổi phòng. Bạn có thể tải lại ảnh.');
    return value.id;
  }

  submit(roomId: string, draft: DraftSend) {
    if (roomId !== this.roomId || this.current.pending) return;
    const cache = this.current;
    cache.sentId = undefined;
    cache.pending = { draft, status: 'retry' };
    sessionStorage.setItem(`block12.pending.${roomId}`, JSON.stringify(draft));
    this.retry();
  }

  retry() {
    const cache = this.current;
    const pending = cache.pending;
    if (!pending || pending.status !== 'retry') return;
    if (this.grant && this.emit({ type: 'message.send', joinId: this.grant, ...pending.draft })) {
      pending.status = 'sending';
      pending.detail = undefined;
      clearTimeout(this.ackTimer);
      this.ackTimer = window.setTimeout(() => {
        pending.status = 'retry';
        pending.detail = 'Chưa nhận được xác nhận.';
        this.update();
      }, 7000);
    }
    this.update();
  }

  editRejected() {
    if (this.current.pending?.status !== 'rejected') return;
    this.current.pending = undefined;
    sessionStorage.removeItem(`block12.pending.${this.roomId}`);
    this.update();
  }

  state(roomId: string) {
    return this.cache(roomId);
  }
}
