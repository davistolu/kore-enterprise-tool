import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Inject, Injectable, Logger, type BeforeApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { CLOUD_ASKS, type CloudAsk, type OfficeCommand, PRINT_PIECE_BYTES } from '@kore/contracts';
import { acceptLink, isPublicKey, type LinkSession } from '@kore/link';
import type { z } from 'zod';
import { RequestContext } from '../../common/context/request-context';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { Copies } from '../../infrastructure/copies/copies.service';
import { FileStore } from '../../infrastructure/storage/file-store';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { AuditService } from '../audit-logs/audit.service';
import { AuthService } from '../auth/auth.service';
import { OfficeInbox } from './office-inbox';
import { OfficeSessions } from './office-sessions';
import { printFile } from './print-files';

type Answers = { [K in CloudAsk]: (serverId: string, body: z.infer<(typeof CLOUD_ASKS)[K]['body']>) => Promise<z.infer<(typeof CLOUD_ASKS)[K]['answer']>> };

const MAX_FAILURES = 20;
const FAILURE_WINDOW_MS = 5 * 60_000;

/** The connection each office server opens to the cloud. Offices always call out. The cloud never calls in. */
@Injectable()
export class OfficeLink implements OnModuleInit, BeforeApplicationShutdown {
  private readonly log = new Logger('Offices');
  private readonly failures = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly sessions: OfficeSessions,
    private readonly inbox: OfficeInbox,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly files: FileStore,
    private readonly copies: Copies,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit() {
    this.copies.answer<{ serverId: string }>('office.commands', ({ serverId }) => (this.sessions.here(serverId) ? this.sendCommands(serverId) : null));
    this.realtime.route('/ws/office', async (req, socket, head) => {
      const ip = this.address(req);
      const f = this.failures.get(ip);
      if (f && f.until > Date.now() && f.count >= MAX_FAILURES) return this.realtime.refuse(socket, 403);
      const ws = await this.realtime.accept(req, socket, head);
      try {
        const { session, publicKey } = await acceptLink(ws, { service: 'kore-cloud', keysOf: (id) => this.keysOf(id) });
        await this.connected(session, publicKey);
      } catch {
        this.noteFailure(ip);
      }
    });
  }

  /** Before the server closes, because closing waits for every open connection to end. */
  beforeApplicationShutdown() {
    this.sessions.dropAll();
  }

  private async keysOf(id: string): Promise<string[] | null> {
    const s = await this.prisma.officeServer.findUnique({ where: { id }, select: { status: true, publicKey: true, nextPublicKey: true } });
    return s?.status === 'ACTIVE' ? [s.publicKey, s.nextPublicKey].filter((k): k is string => Boolean(k)) : null;
  }

  private async connected(session: LinkSession, publicKey: string) {
    const id = session.peerId;
    // The first connection with a new key retires the old one.
    const { count: changed } = await this.prisma.officeServer.updateMany({ where: { id, nextPublicKey: publicKey }, data: { publicKey, nextPublicKey: null, keyChangedAt: new Date() } });
    const server = await this.prisma.officeServer.update({ where: { id }, data: { lastSeenAt: new Date() } });
    if (changed) await this.audit.record(this.prisma, { organisationId: server.organisationId, actor: { id: null, name: server.name }, action: 'office.key_changed', targetType: 'office', targetId: id, targetLabel: server.name, summary: `${server.name} changed its security key` });
    this.sessions.add(id, session);
    session.listen({ ask: (type, body) => RequestContext.run({ requestId: randomUUID() }, () => this.answer(session, publicKey, type, body)) });
    this.log.log(`${server.name} connected`);
    session.onClose(() => this.log.log(`${server.name} disconnected`));
    void this.sendCommands(id).catch((e: Error) => this.log.warn(`Requests to ${server.name} will be tried again: ${e.message}`));
  }

  private async answer(session: LinkSession, publicKey: string, type: string, body: unknown) {
    const serverId = session.peerId;
    // Checked every time, so a removed office is cut off even if this copy never heard that it was removed.
    if (!(await this.keysOf(serverId))?.includes(publicKey)) {
      session.close(4401, 'removed');
      throw new Error('This office is no longer connected.');
    }
    if (!Object.hasOwn(CLOUD_ASKS, type)) throw new Error(`Unknown request: ${type}`);
    const kind = type as CloudAsk;
    const parsed = CLOUD_ASKS[kind].body.safeParse(body);
    if (!parsed.success) throw new Error('The request was not in the expected form.');
    try {
      return await (this.answers[kind] as (id: string, b: unknown) => Promise<unknown>)(serverId, parsed.data);
    } catch (e) {
      this.log.error(`${type} from ${serverId}: ${(e as Error).message}`);
      // The office only needs to know to try again. Details stay in this log.
      throw new Error('The cloud could not do that just now.');
    }
  }

  private readonly answers: Answers = {
    'changes.pull': async (serverId, { after, limit }) => {
      const [rows, server] = await this.prisma.$transaction([
        this.prisma.officeRecord.findMany({ where: { serverId, seq: { gt: after } }, orderBy: { seq: 'asc' }, take: limit }),
        this.prisma.officeServer.update({ where: { id: serverId }, data: { lastSeenAt: new Date() }, select: { lastSeq: true } }),
      ]);
      return { changes: rows.map((r) => ({ seq: r.seq, kind: r.kind, id: r.recordId, data: r.data })), latest: server.lastSeq };
    },
    'changes.applied': async (serverId, { seq }) => {
      await this.prisma.officeServer.update({ where: { id: serverId }, data: { appliedSeq: seq, appliedAt: new Date() } });
      return {};
    },
    'events.push': async (serverId, { events }) => this.inbox.receive(await this.prisma.officeServer.findUniqueOrThrow({ where: { id: serverId } }), events),
    'health.report': async (serverId, health) => {
      await this.prisma.officeServer.update({ where: { id: serverId }, data: { health: health as unknown as Prisma.InputJsonValue, version: health.version, lastSeenAt: new Date() } });
      return {};
    },
    'operator.verify': async (serverId, { email, password, code }) => {
      const server = await this.prisma.officeServer.findUniqueOrThrow({ where: { id: serverId } });
      const { result, userId } = await this.auth.verifyForOffice(email.trim().toLowerCase(), password, code, server);
      // Signing in there needs a permission there. That list is exactly what the office was sent.
      const allowed = userId && (await this.prisma.officeRecord.count({ where: { serverId, kind: 'operator', recordId: userId, data: { not: { equals: null } } } }));
      if (result === 'OK' && !allowed) return { result: 'WRONG', operatorId: null };
      return { result, operatorId: result === 'OK' ? userId : null };
    },
    'print.file': async (serverId, { jobId, side, offset }) => {
      // Only the office the job was sent to, and only until it is finished.
      const job = await this.prisma.printJob.count({ where: { id: jobId, status: { in: ['PENDING', 'PROCESSING'] }, device: { serverId } } });
      const file = job ? await this.files.get(printFile(jobId, side)) : null;
      return { data: file && file.subarray(offset, offset + PRINT_PIECE_BYTES).toString('base64') };
    },
    'keys.replace': async (serverId, { publicKey }) => {
      if (!isPublicKey(publicKey)) throw new Error('Not a usable key.');
      await this.prisma.officeServer.update({ where: { id: serverId }, data: { nextPublicKey: publicKey } });
      return {};
    },
  };

  /** Sends waiting requests, oldest first. One that can't be delivered stays waiting until it runs out of time. */
  async sendCommands(serverId: string) {
    await this.prisma.officeCommand.updateMany({ where: { serverId, status: 'QUEUED', expiresAt: { lte: new Date() } }, data: { status: 'EXPIRED', finishedAt: new Date(), detail: 'The office was not connected in time.' } });
    const session = this.sessions.here(serverId);
    // The copy that holds the connection does it. If there is none, the request waits for the office to come back.
    if (!session) return void (await this.copies.ask('office.commands', { serverId }, 90_000).catch(() => undefined));
    for (const c of await this.prisma.officeCommand.findMany({ where: { serverId, status: 'QUEUED' }, orderBy: { createdAt: 'asc' } })) {
      const command: OfficeCommand = { id: c.id, name: c.name as OfficeCommand['name'], args: c.args, expiresAt: c.expiresAt.toISOString() };
      const r = await session.ask<{ ok: boolean; detail: string | null }>('command', command, 60_000);
      await this.prisma.officeCommand.updateMany({ where: { id: c.id, status: 'QUEUED' }, data: { status: r.ok ? 'DONE' : 'FAILED', detail: r.detail?.slice(0, 500), finishedAt: new Date() } });
    }
  }

  private address(req: IncomingMessage) {
    const forwarded = this.env.NODE_ENV === 'production' ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : '';
    return forwarded || req.socket.remoteAddress || 'unknown';
  }

  private noteFailure(ip: string) {
    const now = Date.now();
    if (this.failures.size > 10_000) for (const [k, v] of this.failures) if (v.until < now) this.failures.delete(k);
    const f = this.failures.get(ip);
    if (f && f.until > now) f.count++;
    else this.failures.set(ip, { count: 1, until: now + FAILURE_WINDOW_MS });
  }
}
