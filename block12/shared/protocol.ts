export interface Room {
  id: string;
  name: string;
}

export interface Message {
  roomId: string;
  seq: number;
  clientMessageId: string;
  displayName: string;
  html: string;
  createdAt: string;
  image: { id: string; width: number; height: number } | null;
}

export interface DraftSend {
  clientMessageId: string;
  html: string;
  uploadId?: string;
}

export type ClientEvent =
  | { type: 'room.join'; requestId: string; roomId: string; displayName: string }
  | ({ type: 'message.send'; joinId: string } & DraftSend);

export type ServerEvent =
  | { type: 'room.joined'; requestId: string; roomId: string; joinId: string; watermark: number }
  | { type: 'message.created' | 'message.ack'; joinId: string; message: Message }
  | { type: 'error'; code: string; detail: string; requestId?: string; joinId?: string; clientMessageId?: string };

export interface History {
  messages: Message[];
  nextAfter: number | null;
  nextBefore: number | null;
}
