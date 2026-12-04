import { config } from '../api/config.js';
import { createStorage } from '../api/storage.js';

const storage = createStorage(config().s3);
try {
  await storage.init();
  console.log('Bucket Block12 đã sẵn sàng.');
} finally {
  storage.close();
}
