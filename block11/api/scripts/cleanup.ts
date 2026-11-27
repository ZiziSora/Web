import {loadConfig} from '../src/config.js';
import {createDatabase, PrismaRepository} from '../src/repository.js';
import {S3Storage} from '../src/storage.js';
import {ImageProcessor} from '../src/images.js';
import {PhotoService} from '../src/lifecycle.js';
const config = loadConfig(), db = createDatabase(config.url), storage = new S3Storage(config.s3);
try {console.info(JSON.stringify(await new PhotoService(new PrismaRepository(db), storage, new ImageProcessor(config.maxPixels, config.widths), config).cleanup(100)));}
finally {storage.close(); await db.$disconnect();}
