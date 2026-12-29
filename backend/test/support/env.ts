import 'dotenv/config';
import 'reflect-metadata';
import { databaseUrl } from './databases';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = databaseUrl(Number(process.env.VITEST_POOL_ID ?? 1));
process.env.WEB_URL = 'http://localhost:4200';
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
for (const key of ['REDIS_URL', 'SMTP_URL', 'S3_BUCKET']) process.env[key] = '';
