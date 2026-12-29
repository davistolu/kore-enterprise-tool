// Compiles as you edit and restarts the server once per clean compile, so a half-saved change never takes it down.
import { spawn } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';

const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
/** Windows sometimes reports changes that didn't happen, so look at the compiled files themselves. */
const newest = () => readdirSync('dist', { recursive: true }).filter((f) => f.endsWith('.js')).reduce((t, f) => Math.max(t, statSync(`dist/${f}`).mtimeMs), 0);
let built = 0;
let api = null;
let closing = false;

function start() {
  const child = spawn(process.execPath, ['dist/main.js'], { stdio: 'inherit' });
  api = child;
  child.on('exit', (code) => {
    if (api !== child) return;
    api = null;
    if (!closing) console.log(`The server stopped (code ${code}). It starts again after the next change.`);
  });
}
function restart() {
  const old = api;
  if (!old) return start();
  api = null;
  old.once('exit', start);
  old.kill();
}

const compiler = spawn(process.execPath, [tsc, '-p', 'tsconfig.build.json', '--watch', '--preserveWatchOutput'], { stdio: ['ignore', 'pipe', 'inherit'] });
compiler.stdout.setEncoding('utf8');
compiler.stdout.on('data', (text) => {
  process.stdout.write(text);
  if (!/Found 0 errors/.test(text)) return;
  const now = newest();
  if (api && now === built) return;
  built = now;
  restart();
});
compiler.on('exit', (code) => close(code ?? 1));

function close(code = 0) {
  if (closing) return;
  closing = true;
  compiler.kill();
  api?.kill();
  process.exit(code);
}
process.on('SIGINT', () => close());
process.on('SIGTERM', () => close());
