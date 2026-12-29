// Runs a private PostgreSQL server for local development, on its own port and in its own folder.
// It never connects to, or changes, any PostgreSQL server that is already on this computer.
//   node scripts/dev-db.mjs start | stop | status | reset
// `reset` empties this product's development database. Run db:migrate and db:seed afterwards.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, '.local', 'pgdata');
const passwordFile = path.join(root, '.local', 'pg-password');
const envFile = path.join(root, 'backend', '.env');
const PORT = process.env.KE_DB_PORT ?? '5442';
const USER = 'kore_enterprise';
const exe = process.platform === 'win32' ? '.exe' : '';

function findBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const base = 'C:\\Program Files\\PostgreSQL';
  if (process.platform === 'win32' && fs.existsSync(base)) {
    const versions = fs.readdirSync(base).filter((v) => fs.existsSync(path.join(base, v, 'bin', 'initdb.exe')));
    versions.sort((a, b) => Number(b) - Number(a));
    if (versions[0]) return path.join(base, versions[0], 'bin');
  }
  return '';
}
const bin = findBin();
const tool = (name) => (bin ? path.join(bin, name + exe) : name + exe);
const running = () => spawnSync(tool('pg_ctl'), ['-D', dataDir, 'status'], { stdio: 'ignore' }).status === 0;

function init() {
  if (fs.existsSync(path.join(dataDir, 'PG_VERSION'))) return;
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  fs.writeFileSync(passwordFile, randomBytes(18).toString('hex'), { mode: 0o600 });
  console.log('Creating the database folder (first time only)...');
  execFileSync(tool('initdb'), ['-D', dataDir, '-U', USER, '-A', 'scram-sha-256', '--pwfile', passwordFile, '-E', 'UTF8', '--locale=C'], { stdio: 'ignore' });
}

function ensureDatabases(password) {
  const env = { ...process.env, PGPASSWORD: password };
  const psql = (sql) => execFileSync(tool('psql'), ['-h', '127.0.0.1', '-p', PORT, '-U', USER, '-d', 'postgres', '-Atc', sql], { env }).toString().trim();
  for (const db of ['kore_enterprise', 'kore_enterprise_test']) {
    if (psql(`select 1 from pg_database where datname='${db}'`) !== '1') psql(`create database ${db}`);
  }
}

function writeEnv(password) {
  if (fs.existsSync(envFile)) return;
  const url = (db) => `postgresql://${USER}:${password}@127.0.0.1:${PORT}/${db}?schema=public`;
  const text = fs
    .readFileSync(path.join(root, 'backend', '.env.example'), 'utf8')
    .replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${url('kore_enterprise')}`)
    .replace(/^TEST_DATABASE_URL=.*$/m, `TEST_DATABASE_URL=${url('kore_enterprise_test')}`)
    .replace(/^ENCRYPTION_KEY=.*$/m, `ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`);
  fs.writeFileSync(envFile, text, { mode: 0o600 });
  console.log('Wrote backend/.env with a generated password and key.');
}

const command = process.argv[2] ?? 'status';
if (command === 'start') {
  init();
  if (!running()) {
    execFileSync(tool('pg_ctl'), ['-D', dataDir, '-l', path.join(root, '.local', 'postgres.log'), '-o', `-p ${PORT} -c listen_addresses=127.0.0.1`, '-w', 'start'], { stdio: 'ignore' });
  }
  const password = fs.readFileSync(passwordFile, 'utf8').trim();
  ensureDatabases(password);
  writeEnv(password);
  console.log(`Database is running on 127.0.0.1:${PORT}.`);
} else if (command === 'reset') {
  if (!running()) throw new Error('Start the database first: pnpm db:start');
  const env = { ...process.env, PGPASSWORD: fs.readFileSync(passwordFile, 'utf8').trim() };
  for (const sql of ['drop database if exists kore_enterprise with (force)', 'create database kore_enterprise']) {
    execFileSync(tool('psql'), ['-h', '127.0.0.1', '-p', PORT, '-U', USER, '-d', 'postgres', '-qc', sql], { env });
  }
  console.log('The development database is now empty.');
} else if (command === 'stop') {
  if (running()) execFileSync(tool('pg_ctl'), ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
  console.log('Database is stopped.');
} else {
  console.log(running() ? `Database is running on 127.0.0.1:${PORT}.` : 'Database is not running.');
}
