import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ADAPTERS } from './adapters';
import { Bridge, VERSION } from './core/bridge';

const names = z.string().transform((v) => v.split(',').map((n) => n.trim()).filter(Boolean)).pipe(z.array(z.enum(Object.keys(ADAPTERS))));
const file = process.env.KORE_BRIDGE_CONFIG;
const settings = z
  .object({ KORE_BRIDGE_DATA: z.string().default('.local/data'), KORE_BRIDGE_PAIRING: z.string().default('../local-api/.local/data/bridge-pairing.json'), KORE_BRIDGE_ADAPTERS: names.default(['pcsc']) })
  .parse({ ...(file && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as object) : {}), ...process.env });

const dataDir = path.resolve(settings.KORE_BRIDGE_DATA);
mkdirSync(dataDir, { recursive: true });
const logFile = path.join(dataDir, 'bridge.log');

/** One file and the one before it, so the log can never fill the disk. */
function log(message: string) {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line);
  if (existsSync(logFile) && statSync(logFile).size > 2_000_000) renameSync(logFile, `${logFile}.1`);
  appendFileSync(logFile, `${line}\n`);
}

const bridge = new Bridge({ dataDir, pairingFile: path.resolve(settings.KORE_BRIDGE_PAIRING), adapters: settings.KORE_BRIDGE_ADAPTERS.map((n) => ADAPTERS[n]()), log });
log(`Korè Device Bridge ${VERSION} is starting with: ${settings.KORE_BRIDGE_ADAPTERS.join(', ')}`);
const stop = () => void bridge.stop().then(() => process.exit(0));
// The Windows service has no signal to send. It closes our input instead, which also happens if it is ended by force.
if (process.env.KORE_SERVICE) process.stdin.on('close', stop).resume();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
bridge.start().catch((e: Error) => {
  log(`Could not start: ${e.message}`);
  process.exit(1);
});
