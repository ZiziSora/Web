import { PrismaPg } from '@prisma/adapter-pg';
import { createChat } from './chat.js';
import { config } from './config.js';
import { PrismaClient } from './generated/prisma/client.js';
import { createStorage } from './storage.js';

const settings = config();
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: settings.databaseUrl }, { schema: 'block12' }) });
const storage = createStorage(settings.s3);
await db.$connect();
const chat = createChat({ db, storage, secret: settings.sessionSecret, origin: settings.origin });
chat.server.listen(settings.port, '127.0.0.1', () => console.log(`Block12 API · http://127.0.0.1:${settings.port}`));
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  try {
    await chat.close();
  } finally {
    await db.$disconnect();
    storage.close();
  }
}
process.on('SIGINT', () => { void close(); });
process.on('SIGTERM', () => { void close(); });
