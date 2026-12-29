import 'dotenv/config';
import { z } from 'zod';

const optional = z.string().trim().transform((v) => v || undefined).optional();

/**
 * Neon shows its pooled address first. The backend can't use that one: it refuses the settings sent on connecting, and
 * copies of the backend can't hear each other through it. The direct address is the same without "-pooler".
 */
export const directAddress = (url: string) => url.trim().replace(/-pooler(\.[^/?@]*\bneon\.tech\b)/, '$1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4100),
  WEB_URL: z.url().default('http://localhost:4200'),
  DATABASE_URL: z.string().min(1).transform(directAddress),
  ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64 encoded'),
  REDIS_URL: optional,
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).default(60),
  SESSION_MAX_HOURS: z.coerce.number().int().min(1).default(12),
  SMTP_URL: optional,
  EMAIL_FROM: z.string().default('Korè Enterprise <no-reply@example.com>'),
  ID_CHECK_URL: z.url().optional().or(z.literal('').transform(() => undefined)),
  /** Keeps files in this folder instead of S3. For an install with a single API server and a backed-up disk. */
  FILES_DIR: optional,
  S3_BUCKET: optional,
  S3_REGION: optional,
  S3_ENDPOINT: optional,
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
});

export type Env = z.infer<typeof schema>;

/** Reads and checks settings once. Error text names the setting but never prints its value. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Settings are missing or wrong. ${problems}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production' && !env.WEB_URL.startsWith('https://')) {
    throw new Error('WEB_URL must use https in production.');
  }
  return env;
}
