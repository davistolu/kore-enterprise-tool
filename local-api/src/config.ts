import { existsSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const flag = z.stringbool().default(false);

const schema = z.object({
  KORE_OFFICE_DATA: z.string().default('.local/data'),
  KORE_OFFICE_PORT: z.coerce.number().int().min(1).max(65535).default(4300),
  /** Set to 0.0.0.0 by the installer so other computers in the office can reach it. */
  KORE_OFFICE_HOST: z.string().default('127.0.0.1'),
  /** Names this server answers to, besides its own computer name and private addresses. */
  KORE_OFFICE_NAMES: z.string().default('kore-server.local'),
  KORE_OFFICE_TLS_PFX: z.string().optional(),
  KORE_OFFICE_TLS_PASSPHRASE_FILE: z.string().optional(),
  /** Written by the installer, so people are reminded before the certificate runs out. */
  KORE_OFFICE_TLS_EXPIRES: z.iso.date().optional(),
  /** Off by default: without encryption, anyone on the network could read a password being typed. */
  KORE_OFFICE_ALLOW_PLAIN_LAN: flag,
  KORE_CLOUD_URL: z.url().default('http://localhost:4100'),
  KORE_BRIDGE_PORT: z.coerce.number().int().min(0).max(65535).default(4310),
  /** Where the note for the Device Bridge is left. The installer uses a folder only the two services can open. */
  KORE_OFFICE_PAIRING_FILE: z.string().optional(),
  KORE_OFFICE_WEB: z.string().optional(),
});

export type Config = ReturnType<typeof readConfig>;

/** Settings come from the environment, or from the file the installer writes. */
export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const file = env.KORE_OFFICE_CONFIG;
  const saved = file && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>) : {};
  const parsed = schema.safeParse({ ...saved, ...env });
  if (!parsed.success) throw new Error(`Check these settings: ${parsed.error.issues.map((i) => `${i.path.join('.')} (${i.message})`).join(', ')}`);
  const c = parsed.data;
  const cloud = new URL(c.KORE_CLOUD_URL);
  if (cloud.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(cloud.hostname)) throw new Error('KORE_CLOUD_URL must start with https://.');
  return {
    dataDir: path.resolve(c.KORE_OFFICE_DATA),
    port: c.KORE_OFFICE_PORT,
    host: c.KORE_OFFICE_HOST,
    names: [...c.KORE_OFFICE_NAMES.split(','), hostname(), `${hostname()}.local`, 'localhost'].map((n) => n.trim().toLowerCase()).filter(Boolean),
    tls: c.KORE_OFFICE_TLS_PFX ? { pfx: c.KORE_OFFICE_TLS_PFX, passphraseFile: c.KORE_OFFICE_TLS_PASSPHRASE_FILE, expires: c.KORE_OFFICE_TLS_EXPIRES } : null,
    allowPlainLan: c.KORE_OFFICE_ALLOW_PLAIN_LAN,
    cloudUrl: cloud.origin,
    bridgePort: c.KORE_BRIDGE_PORT,
    pairingFile: path.resolve(c.KORE_OFFICE_PAIRING_FILE ?? path.join(c.KORE_OFFICE_DATA, 'bridge-pairing.json')),
    webDir: c.KORE_OFFICE_WEB ? path.resolve(c.KORE_OFFICE_WEB) : null,
  };
}
export const VERSION = '0.1.0';
