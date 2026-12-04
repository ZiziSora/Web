import { PrismaPg } from '@prisma/adapter-pg';
import { createChat } from '../api/chat.js';
import { config } from '../api/config.js';
import { PrismaClient } from '../api/generated/prisma/client.js';
import { saveMessage } from '../api/messages.js';
import { createStorage } from '../api/storage.js';

const settings = config();
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: settings.databaseUrl }, { schema: 'block12' }) });
const storage = createStorage(settings.s3);
let dropAck = false;
let failPut = false;
let failDelete = false;

const chat = createChat({
  db, secret: settings.sessionSecret, origin: settings.origin,
  storage: {
    ...storage,
    async put(key, data) {
      if (failPut) { failPut = false; throw new Error('test: object write failed'); }
      await storage.put(key, data);
    },
    async remove(key) {
      if (failDelete) { failDelete = false; throw new Error('test: object deletion failed'); }
      await storage.remove(key);
    },
  },
  acknowledge(ws, event) {
    if (dropAck) {
      dropAck = false;
      ws.terminate();
    } else {
      ws.send(JSON.stringify(event));
    }
  },
});

type Action = 'dropAck' | 'failPut' | 'failDelete' | 'sweep' | 'stop' | 'saveWithoutNotify';

process.on('message', async ({ id, action, html, sessionId, clientMessageId }: {
  id: string; action: Action; html: string; sessionId: string; clientMessageId: string;
}) => {
  try {
    switch (action) {
      case 'dropAck': dropAck = true; break;
      case 'failPut': failPut = true; break;
      case 'failDelete': failDelete = true; break;
      case 'sweep': await chat.sweep(); break;
      case 'saveWithoutNotify':
        await saveMessage(db, sessionId, 'chung', 'Kiểm tra bộ phát', { html, clientMessageId });
        break;
      case 'stop':
        await chat.close();
        await db.$disconnect();
        storage.close();
        process.send?.({ id }, () => process.disconnect());
        return;
    }
    process.send?.({ id });
  } catch (error) {
    process.send?.({ id, error: error instanceof Error ? error.message : String(error) });
  }
});

await db.$connect();
chat.server.listen(settings.port, '127.0.0.1', () => process.send?.({ id: 'ready' }));
