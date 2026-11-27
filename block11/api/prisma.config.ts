import { defineConfig } from 'prisma/config';
import { databaseConfig } from './src/config.js';
export default defineConfig({ schema: 'prisma/schema.prisma', migrations: { path: 'prisma/migrations' }, datasource: { url: databaseConfig(process.env.DIRECT_URL || process.env.DATABASE_URL || 'postgresql://localhost:5432/postgres?schema=block11').url } });
