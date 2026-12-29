import { existsSync, readFileSync } from 'node:fs';
import { createServer as createHttp, type Server } from 'node:http';
import { createServer as createHttps } from 'node:https';
import path from 'node:path';
import { addDays, assuranceOf, type LocalPermission, localDay, PUNCHES, type ShiftRules, summariseDay } from '@kore/contracts';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { VERSION } from '../config';
import { officeRules } from '../db/stores';
import { UserError } from '../errors';
import type { OfficeServer } from '../office-server';
import type { Operator } from '../office/sign-in';
import { isThisComputer, refusal } from './network';

const COOKIE = 'kore_office';
const HEADER = 'x-requested-with';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- how Express lets requests carry extra fields
  namespace Express {
    interface Request {
      operator: Operator;
    }
  }
}

const cookieOf = (header: string | undefined) => header?.split(';').map((c) => c.trim().split('=')).find(([k]) => k === COOKIE)?.[1];
const text = (max: number, min = 1) => z.string().trim().min(min, 'This is required.').max(max);

export function webServer(o: OfficeServer): Server {
  const { config } = o;
  const app = express();
  app.disable('x-powered-by');
  const secure = config.tls !== null;
  const gate = { names: config.names, secure, allowPlainLan: config.allowPlainLan };

  app.use((req, res, next) => {
    const why = refusal(req, gate);
    if (why) return void res.status(403).json({ error: { code: 'not_allowed', message: why } });
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    });
    next();
  });

  const api = express.Router();
  app.use('/api/v1', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Another website can't add this header, so it can't act through someone's open session.
    if (req.method !== 'GET' && req.get(HEADER) !== 'kore-enterprise') return next(new UserError(403, 'This request didn’t come from the office screens.'));
    next();
  });
  api.use(express.json({ limit: '50kb' }));

  const cookie = (res: Response, token: string | null) => res.cookie(COOKIE, token ?? '', { httpOnly: true, sameSite: 'strict', secure, path: '/', ...(token ? {} : { maxAge: 0 }) });

  // Before sign-in
  api.get('/state', (req, res) => {
    const office = o.records.office();
    res.json({ paired: o.sync.paired, setUpHere: isThisComputer(req.socket.remoteAddress ?? ''), office: office?.name ?? o.settings.get('serverName'), organisation: office?.organisation ?? null, cloud: o.sync.status.state, version: VERSION });
  });
  api.post('/set-up/pair', async (req, res) => {
    if (!isThisComputer(req.socket.remoteAddress ?? '')) throw new UserError(403, 'Set this server up on the office computer itself.');
    res.json(await o.pair(z.object({ code: text(20, 8) }).parse(req.body).code));
  });
  api.post('/session', async (req, res) => {
    const b = z.object({ email: text(254), password: z.string().min(1, 'This is required.').max(200), code: z.string().trim().max(10).nullish() }).parse(req.body);
    const { token, operator, offline } = await o.signIn.signIn({ email: b.email, password: b.password, code: b.code || null, address: req.socket.remoteAddress ?? '' });
    cookie(res, token);
    res.json({ operator, offline });
  });

  // From here on, someone must be signed in. Each route also names the access it needs.
  api.use((req, _res, next) => {
    const operator = o.signIn.find(cookieOf(req.headers.cookie));
    if (!operator) return next(new UserError(401, 'Please sign in.', 'signed_out'));
    req.operator = operator;
    next();
  });
  const needs = (p: LocalPermission) => (req: Request, _res: Response, next: NextFunction) => next(req.operator.permissions.includes(p) ? undefined : new UserError(403, 'You don’t have access to this at the office.'));
  const by = (req: Request) => ({ id: req.operator.id, name: req.operator.name });

  api.get('/session', (req, res) => void res.json({ operator: req.operator }));
  api.delete('/session', (req, res) => {
    o.signIn.signOut(cookieOf(req.headers.cookie)!);
    cookie(res, null);
    res.status(204).end();
  });
  api.use(needs('local.view'));

  const employeeCard = (id: string) => {
    const c = o.cards.ofEmployee(id);
    return c && { id: c.id, state: c.state, technology: c.technology, confirmed: c.confirmed, assurance: assuranceOf(c.technology, false) };
  };
  const person = (id: string) => {
    const e = o.records.get('employee', id);
    return e ? { id, name: e.name, staffNumber: e.staffNumber, department: e.department } : { id, name: 'Someone no longer at this office', staffNumber: '', department: null };
  };

  api.get('/overview', async (_req, res) => {
    const rules = officeRules(o.records);
    const today = localDay(new Date(), rules.timeZone);
    const people = dayOf(today);
    const emergency = o.doors.all().filter((d) => d.mode !== 'NORMAL').map((d) => ({ name: d.name, mode: d.mode }));
    const count = (...s: string[]) => people.filter((p) => s.includes(p.status)).length;
    const waiting = o.events.waiting();
    res.json({
      today, office: o.records.office(),
      attendance: { people: people.length, here: people.filter((p) => p.inside).length, late: people.filter((p) => p.lateMinutes > 0).length, absent: count('ABSENT'), expected: count('EXPECTED') },
      sync: { ...o.sync.status, lastSyncAt: o.sync.lastSyncAt, waiting: waiting.count, oldestAt: waiting.oldestAt, refused: waiting.refused },
      bridge: { online: o.bridge.online, version: o.bridge.version, paired: o.bridge.paired }, devices: devices(), emergency, machine: await o.health(), lastBackupAt: o.settings.get('lastBackupAt'),
    });
  });

  // Attendance
  const dayOf = (day: string) => {
    const { timeZone, holidays, ...rules } = officeRules(o.records);
    const shifts = new Map(o.records.all('shift').map((s) => [s.id, s as ShiftRules & { name: string }]));
    const punches = Map.groupBy(o.attendance.day(day), (p) => p.employeeId);
    const now = new Date();
    return o.records
      .all('employee')
      .filter((e) => e.startsOn <= day || punches.has(e.id))
      .map((e) => {
        const own = punches.get(e.id) ?? [];
        const shift = (e.shiftId && shifts.get(e.shiftId)) || null;
        const last = own.at(-1);
        const { firstIn, lastOut, ...sum } = summariseDay(day, own.map((p) => ({ punch: p.punch, at: new Date(p.at) })), e.status === 'ACTIVE' ? shift : null, rules, timeZone, now, holidays.includes(day) ? 'HOLIDAY' : e.away.some((a) => a.from <= day && day <= a.to) ? 'ON_LEAVE' : null);
        return { ...person(e.id), shift: shift && { name: shift.name, start: shift.start, end: shift.end }, ...sum, firstIn, lastOut, inside: sum.status === 'WORKING' || (!!last && last.punch !== 'OUT' && sum.status !== 'NOT_CHECKED_OUT'), onBreak: last?.punch === 'BREAK_START' && sum.status !== 'NOT_CHECKED_OUT', simulated: own.some((p) => p.simulated) };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  };
  api.get('/attendance', (req, res) => {
    const today = localDay(new Date(), officeRules(o.records).timeZone);
    const { day } = z.object({ day: z.iso.date().default(today) }).parse(req.query);
    if (day > today || day < addDays(today, -120)) throw new UserError(400, 'Choose a day in the last four months.');
    res.json({ day, today, people: dayOf(day) });
  });
  api.get('/attendance/recent', (_req, res) => void res.json(o.attendance.recent(50).map((a) => ({ ...a, employee: person(a.employeeId) }))));
  api.post('/attendance', needs('local.attendance'), (req, res) => {
    const b = z.object({ employeeId: z.uuid('Choose a person.'), punch: z.enum(PUNCHES), at: z.iso.datetime(), note: text(300, 3) }).parse(req.body);
    o.desk.recordByHand(by(req), b);
    o.live.changed('attendance');
    res.status(204).end();
  });

  // People and cards
  api.get('/employees', (req, res) => {
    const { search } = z.object({ search: z.string().trim().max(100).default('') }).parse(req.query);
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    res.json(o.records.all('employee').filter((e) => words.every((w) => `${e.name} ${e.staffNumber} ${e.department ?? ''}`.toLowerCase().includes(w))).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 200).map((e) => ({ id: e.id, name: e.name, staffNumber: e.staffNumber, department: e.department, position: e.position, status: e.status, startsOn: e.startsOn, card: employeeCard(e.id) })));
  });
  api.get('/cards', needs('local.cards'), (_req, res) => void res.json(o.cards.all().map((c) => ({ ...c, assurance: assuranceOf(c.technology, false), employee: c.employeeId ? person(c.employeeId) : null }))));
  api.get('/cards/on-reader', needs('local.cards'), (_req, res) => {
    const r = o.desk.latestRead;
    if (!r || Date.now() - Date.parse(r.at) > 120_000) return void res.json(null);
    res.json({ ...r, holder: o.desk.holderOf(r.uid) });
  });
  /** Every reader, real ones first, then those meant for registering cards. */
  api.get('/cards/readers', needs('local.cards'), (_req, res) => {
    const rank = (d: { simulated: boolean; purpose: string }) => (d.simulated ? 2 : 0) + (d.purpose === 'REGISTRATION' ? 0 : 1);
    res.json(devices().filter((d) => d.kind === 'READER' && !(d.known && !d.enabled)).sort((a, b) => rank(a) - rank(b)).map((d) => ({ id: d.key, name: d.name, simulated: d.simulated, ready: o.bridge.online && d.state === 'READY' })));
  });
  /** Answers when a card has been held to the reader, or after a while without one. */
  api.post('/cards/scan', needs('local.cards'), async (req, res) => {
    const { reader } = z.object({ reader: z.string().max(200) }).parse(req.body);
    let waiting = true;
    res.on('close', () => waiting && o.desk.stopScan(reader));
    const read = await o.desk.startScan(reader).finally(() => (waiting = false));
    res.json(read);
  });
  api.post('/cards', needs('local.cards'), (req, res) => {
    const b = z.object({ employeeId: z.uuid('Choose a person.'), readId: z.uuid(), replace: z.boolean().default(false) }).parse(req.body);
    res.status(201).json({ id: o.giveCard(by(req), b) });
  });
  api.post('/cards/:id/block', needs('local.cards'), (req, res) => {
    o.desk.blockCard(by(req), z.uuid().parse(req.params.id), z.object({ reason: text(300, 3) }).parse(req.body).reason);
    o.live.changed('card');
    void o.doorDesk.update();
    res.status(204).end();
  });

  // Doors
  const doorName = (id: string) => o.doors.get(id)?.name ?? 'A door no longer at this office';
  api.get('/doors', (_req, res) => {
    const all = new Map(o.devices.all().map((d) => [d.key, d]));
    res.json(o.doors.all().map(({ controllerKey, ...d }) => {
      const c = controllerKey ? all.get(controllerKey) : undefined;
      const report = c && o.doorDesk.report(c.key);
      return { ...d, last: o.doors.lastState(d.id), controller: c ? { key: c.key, name: o.records.device(c.key)?.name ?? c.name, state: c.state, simulated: c.simulated, list: report ? { ok: report.ok, detail: report.detail, at: report.at, entries: report.entries } : null } : null };
    }));
  });
  api.get('/doors/events', (_req, res) => void res.json(o.doors.events(100).map((e) => ({
    id: e.id, at: e.at, door: doorName(e.data.doorId), by: e.data.by?.name ?? null, simulated: e.data.simulated,
    ...('granted' in e.data ? { kind: 'tried', granted: e.data.granted, reason: e.data.reason, person: e.data.employeeId ? person(e.data.employeeId).name : null, state: null } : { kind: 'door', state: e.data.state, note: e.data.reason }),
  }))));
  const reason = z.object({ reason: text(300, 3) });
  api.post('/doors/:id/release', needs('local.access'), async (req, res) => {
    await o.doorDesk.release(by(req), z.uuid().parse(req.params.id), reason.parse(req.body).reason);
    res.status(204).end();
  });
  api.post('/doors/mode', needs('local.access'), async (req, res) => {
    const b = reason.extend({ doorIds: z.array(z.uuid()).min(1).max(200).nullable(), mode: z.enum(['NORMAL', 'LOCKED', 'OPEN']) }).parse(req.body);
    // Recorded here either way. The answer says whether the doors themselves have it yet.
    res.json(await o.doorDesk.setMode(by(req), b.doorIds, b.mode, b.reason));
  });

  // Printing
  api.get('/print-jobs', (_req, res) => void res.json(o.printing.list().map(({ deviceKey, ...j }) => {
    const d = o.devices.get(deviceKey);
    return { ...j, printer: d ? { name: o.records.device(deviceKey)?.name ?? d.name, state: d.state, simulated: d.simulated } : null };
  })));
  api.post('/print-jobs/:id/cancel', needs('local.cards'), (req, res) => {
    o.printing.cancel(by(req), z.uuid().parse(req.params.id));
    res.status(204).end();
  });

  // Devices
  const devices = () => o.devices.all().map((d) => {
    const set = o.records.device(d.key);
    return { ...d, name: set?.name ?? d.name, purpose: set?.purpose ?? 'NONE', location: set?.location ?? null, enabled: set?.enabled ?? false, known: !!set };
  });
  api.get('/devices', (_req, res) => void res.json({ bridge: { online: o.bridge.online, version: o.bridge.version, paired: o.bridge.paired }, devices: devices() }));
  api.post('/devices/:key/test', needs('local.devices'), async (req, res) => void res.json(await o.bridge.command('device.test', String(req.params.key), {})));
  api.post('/devices/:key/simulate', needs('local.devices'), async (req, res) => {
    const key = String(req.params.key);
    if (!o.devices.get(key)?.simulated) throw new UserError(409, 'Only simulated devices can pretend.');
    const b = z.discriminatedUnion('action', [
      z.object({ action: z.literal('card'), uid: z.string().regex(/^[0-9A-F]{8,20}$/, 'Use a card number such as 04A1B2C3D4E5F6.'), technology: z.enum(['NTAG215', 'DESFIRE_EV2', 'DESFIRE_EV3']).nullable(), doorId: z.uuid().optional() }),
      z.object({ action: z.literal('door'), doorId: z.uuid(), state: z.enum(['OPENED', 'CLOSED', 'FORCED', 'HELD_OPEN']) }),
      z.object({ action: z.literal('state'), state: z.enum(['READY', 'OFFLINE', 'ERROR']) }),
    ]).parse(req.body);
    if (b.action === 'door') return void res.json(await o.bridge.command('simulate.door', key, { doorId: b.doorId, state: b.state }));
    res.json(b.action === 'card' ? await o.bridge.command('simulate.card', key, { uid: b.uid, technology: b.technology, doorId: b.doorId }) : await o.bridge.command('simulate.state', key, { state: b.state }));
  });
  api.post('/bridge/new-pairing', needs('local.devices'), (req, res) => {
    o.bridge.newPairing();
    o.logs.write('WARNING', 'Device Bridge', 'A new Device Bridge was allowed to connect.', by(req));
    res.status(204).end();
  });

  // Sync and history
  api.get('/sync', (_req, res) => void res.json({ ...o.sync.status, lastSyncAt: o.sync.lastSyncAt, appliedSeq: o.sync.appliedSeq, ...o.events.waiting(), waiting: o.events.listWaiting(100) }));
  api.post('/sync/now', async (_req, res) => {
    if (!o.sync.session) {
      o.sync.stop();
      o.sync.start();
      throw new UserError(503, 'Korè Enterprise can’t be reached right now. Trying again.');
    }
    await o.sync.tick();
    res.status(204).end();
  });
  api.get('/logs', (req, res) => {
    const q = z.object({ before: z.coerce.number().int().optional(), level: z.enum(['INFO', 'WARNING', 'ERROR']).optional() }).parse(req.query);
    res.json(o.logs.list({ ...q, limit: 100 }));
  });

  api.use((_req, _res, next) => next(new UserError(404, 'There is nothing here.')));

  if (config.webDir && existsSync(config.webDir)) {
    app.use(express.static(config.webDir, { index: false, setHeaders: (res, file) => void res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache') }));
    app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(config.webDir!, 'index.html')) : next()));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof UserError) return void res.status(err.status).json({ error: { code: err.code, message: err.message } });
    if (err instanceof z.ZodError) return void res.status(422).json({ error: { code: 'invalid', message: 'Check the highlighted fields.', fields: Object.fromEntries(err.issues.map((i) => [i.path.join('.'), i.message])) } });
    const status = (err as { status?: number }).status;
    if (status && status < 500) return void res.status(status).json({ error: { code: 'bad_request', message: 'That request couldn’t be read.' } });
    o.logs.write('ERROR', 'Office screens', (err as Error).message);
    res.status(500).json({ error: { code: 'server', message: 'Something went wrong on the office server. Try again.' } });
  });

  const server = config.tls ? (createHttps({ pfx: readFileSync(config.tls.pfx), passphrase: config.tls.passphraseFile ? readFileSync(config.tls.passphraseFile, 'utf8').trim() : undefined, minVersion: 'TLSv1.2' }, app) as unknown as Server) : createHttp(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1_024 });
  server.on('upgrade', (req, socket, head) => {
    const token = cookieOf(req.headers.cookie);
    // The page's own address must match, so another site can't open this with someone's session.
    const sameSite = !req.headers.origin || new URL(req.headers.origin).host === req.headers.host;
    if (refusal(req, gate) || req.url !== '/ws/live' || !sameSite || !o.signIn.find(token)) return void socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
    wss.handleUpgrade(req, socket, head, (ws) => o.live.add(ws, () => o.signIn.find(token)));
  });
  return server;
}
