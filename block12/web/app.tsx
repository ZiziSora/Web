import { useEffect, useLayoutEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { BookOpen, Hash, MessageCircle, MessagesSquare, RefreshCw } from 'lucide-react';
import type { Message, Room } from '../shared/protocol.js';
import { request, roomUrl } from './api.js';
import { ChatClient } from './chat-client.js';
import { Composer } from './composer.js';

const initialRooms: Room[] = [{ id: 'chung', name: 'Phòng chung' }, { id: 'hoc-tap', name: 'Góc học tập' }];
const clock = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full' });

function RoomIcon({ roomId, size = 19 }: { roomId: string; size?: number }) {
  return roomId === 'hoc-tap' ? <BookOpen size={size} /> : <Hash size={size} />;
}

function Sidebar({ rooms, roomId, name, select }: {
  rooms: Room[]; roomId: string; name: string; select: (id: string) => void;
}) {
  return <aside className="sidebar">
    <div className="brand">
      <div className="brand-icon"><MessagesSquare size={24} /></div>
      <div><strong>Phòng trò chuyện</strong><span>Block12</span></div>
    </div>
    <nav aria-label="Phòng trò chuyện">
      <h2>PHÒNG</h2>
      {rooms.map(room => <button key={room.id} type="button" onClick={() => select(room.id)}
        aria-current={roomId === room.id ? 'true' : undefined}>
        <RoomIcon roomId={room.id} />{room.name}
      </button>)}
    </nav>
    {name && <div className="profile">
      <div className="avatar">{initials(name)}</div>
      <div><strong>{name}</strong><span>Phiên ẩn danh</span></div>
    </div>}
  </aside>;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('vi');
}

export function App() {
  const [name, setName] = useState(() => sessionStorage.getItem('block12.name') || '');
  const [entryRoom, setEntryRoom] = useState(initialRooms[0].id);
  if (name) return <Chat name={name} />;
  function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('displayName') as HTMLInputElement;
    const displayName = input.value.trim();
    if (!displayName || /[\p{Cc}\p{Cf}]/u.test(displayName)) {
      input.setCustomValidity('Nhập tên hiển thị hợp lệ.');
      input.reportValidity();
      return;
    }
    sessionStorage.setItem('block12.name', displayName);
    sessionStorage.setItem('block12.room', entryRoom);
    setName(displayName);
  }
  return <div className="layout">
    <Sidebar rooms={initialRooms} roomId={entryRoom} name="" select={setEntryRoom} />
    <main className="entry">
      <form onSubmit={enter} className="entry-card">
        <div className="room-emblem"><MessageCircle size={29} /></div>
        <h1>Tham gia trò chuyện</h1>
        <label htmlFor="displayName">Tên hiển thị</label>
        <input id="displayName" name="displayName" autoComplete="off" maxLength={48} required
          onInput={event => event.currentTarget.setCustomValidity('')} placeholder="Nhập tên của bạn" />
        <label htmlFor="entryRoom">Phòng</label>
        <select id="entryRoom" value={entryRoom} onChange={event => setEntryRoom(event.target.value)}>
          {initialRooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
        </select>
        <button className="primary" type="submit">Vào phòng</button>
      </form>
    </main>
  </div>;
}

const connectionText = {
  connecting: 'Đang kết nối', offline: 'Mất kết nối', joining: 'Đang vào phòng',
  loading: 'Đang tải tin nhắn', ready: 'Đã kết nối',
};

function Chat({ name }: { name: string }) {
  const [, render] = useReducer(value => value + 1, 0);
  const [client] = useState(() => new ChatClient(name, render));
  useEffect(() => {
    client.start();
    return () => client.stop();
  }, [client]);
  const rooms = client.rooms.length ? client.rooms : initialRooms;
  const room = rooms.find(value => value.id === client.roomId) || rooms[0];
  return <div className="layout">
    <Sidebar rooms={rooms} roomId={room.id} name={name}
      select={id => { if (id !== client.roomId) client.select(id); }} />
    <main className="channel">
      <header className="channel-header">
        <div className="header-room"><span className="header-icon"><RoomIcon roomId={room.id} size={22} /></span>
          <h1>{room.name}</h1>
        </div>
        <div className={`connection ${client.status}`} role="status"><span />{connectionText[client.status]}</div>
      </header>
      {client.error && <div className="channel-error" role="alert">{client.error}</div>}
      <Timeline key={room.id} client={client} room={room} />
      <div className="composer-area">
        {rooms.map(item => <Composer key={item.id} client={client} room={item} visible={item.id === room.id} />)}
      </div>
    </main>
  </div>;
}

function Timeline({ client, room }: { client: ChatClient; room: Room }) {
  const viewport = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const prepend = useRef<number | undefined>(undefined);
  const [older, setOlder] = useState(false);
  const [error, setError] = useState('');
  const cache = client.state(room.id);
  const messages = [...cache.messages.values()].sort((a, b) => a.seq - b.seq);

  useLayoutEffect(() => {
    const list = viewport.current;
    if (!list) return;
    if (prepend.current !== undefined) {
      list.scrollTop += list.scrollHeight - prepend.current;
      prepend.current = undefined;
    } else if (bottom.current) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  async function loadOlder() {
    setOlder(true);
    setError('');
    if (viewport.current) prepend.current = viewport.current.scrollHeight;
    try {
      await client.older();
    } catch (err) {
      prepend.current = undefined;
      setError(err instanceof Error ? err.message : 'Không tải được tin cũ.');
    } finally {
      setOlder(false);
    }
  }

  return <div className="timeline" ref={viewport} onScroll={event => {
    const el = event.currentTarget;
    bottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }}>
    {!messages.length && client.status !== 'ready' && <div className="empty">
      <div className="room-emblem"><RoomIcon roomId={room.id} size={30} /></div>
      <h2>{connectionText[client.status]}</h2>
    </div>}
    {!messages.length && client.status === 'ready' && <div className="empty">
      <div className="room-emblem"><RoomIcon roomId={room.id} size={30} /></div>
      <h2>Chưa có tin nhắn</h2>
      <p>Gửi tin đầu tiên trong {room.name}.</p>
    </div>}
    {!!messages.length && <div className="message-list" aria-label="Tin nhắn">
      {cache.before !== null && <button className="older" disabled={older || !client.grant} onClick={() => void loadOlder()}>
        <RefreshCw size={14} />{older ? 'Đang tải…' : 'Tải tin cũ'}
      </button>}
      {error && <p role="alert">{error}</p>}
      {messages.map((message, index) => {
        const date = calendar.format(new Date(message.createdAt));
        const previous = messages[index - 1];
        return <div key={message.seq}>
          {(!previous || calendar.format(new Date(previous.createdAt)) !== date) && <div className="date-line"><span>{date}</span></div>}
          <MessageRow message={message} grant={client.grant} />
        </div>;
      })}
    </div>}
  </div>;
}

function MessageRow({ message, grant }: { message: Message; grant?: string }) {
  const date = new Date(message.createdAt);
  return <article className="message" data-seq={message.seq}>
    <div className="avatar" aria-hidden="true">{initials(message.displayName)}</div>
    <div className="message-detail">
      <header><strong>{message.displayName}</strong><time dateTime={message.createdAt}>{clock.format(date)}</time></header>
      {message.html && <div className="rich-text" dangerouslySetInnerHTML={{ __html: message.html }} />}
      {message.image && <Attachment image={message.image} roomId={message.roomId} grant={grant} />}
    </div>
  </article>;
}

function Attachment({ image, roomId, grant }: { image: NonNullable<Message['image']>; roomId: string; grant?: string }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useReducer(value => value + 1, 0);
  useEffect(() => {
    if (!grant) return;
    const controller = new AbortController();
    let objectUrl = '';
    setFailed(false);
    void request(`${roomUrl(roomId)}/images/${image.id}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    }, grant).then(response => response.blob()).then(blob => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl('');
    };
  }, [image.id, roomId, grant, attempt]);

  if (url) return <img className="attachment" src={url} width={image.width} height={image.height} alt="Ảnh đính kèm" />;
  if (failed) return <button type="button" className="older" onClick={retry}>Thử lại tải ảnh</button>;
  return <div className="image-placeholder" style={{ aspectRatio: `${image.width} / ${image.height}` }}>Đang tải ảnh</div>;
}
