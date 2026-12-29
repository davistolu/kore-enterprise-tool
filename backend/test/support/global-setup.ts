import 'dotenv/config';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { compile } from './compile';
import { databaseUrl, WORKERS } from './databases';

/** Rebuilds the empty test database from the migrations, then copies it once per worker. */
export default async function setup() {
  await Promise.all([compile(), databases()]);
}

async function databases() {
  const main = new URL(databaseUrl());
  const name = main.pathname.slice(1);
  const admin = new Client({ connectionString: Object.assign(new URL(main), { pathname: '/postgres' }).toString() });
  await admin.connect();
  const names = [name, ...Array.from({ length: WORKERS }, (_, i) => `${name}_${i + 1}`)];
  for (const n of names) await admin.query(`DROP DATABASE IF EXISTS "${n}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  await promisify(execFile)(process.execPath, [path.resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: main.toString() } });
  for (const n of names.slice(1)) await admin.query(`CREATE DATABASE "${n}" TEMPLATE "${name}"`);
  await admin.end();
}
