import {loadConfig} from '../src/config.js';
import {S3Storage} from '../src/storage.js';
const storage = new S3Storage(loadConfig().s3);
try {await storage.init(); console.info('Private photo bucket ready.');} finally {storage.close();}
