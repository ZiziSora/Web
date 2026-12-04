import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { databaseUrl } from './api/database-url.js';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: databaseUrl(process.env.DIRECT_URL || process.env.DATABASE_URL || 'postgresql://localhost/postgres'),
  },
});
