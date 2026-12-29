import { randomInt } from 'node:crypto';
import { HttpStatus, Injectable, type OnModuleInit } from '@nestjs/common';
import { OFFICE_COMMANDS, type OfficeCommandName, type PairAnswer } from '@kore/contracts';
import { isPublicKey } from '@kore/link';
import { RequestContext } from '../../common/context/request-context';
import { AppError, conflict, invalid, notFound } from '../../common/errors';
import { contains, paginate } from '../../common/pagination';
import { sha256 } from '../../common/utils/crypto';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { chooseFromList } from '../organisation/structure';
import { OfficeFeed } from './office-feed';
import { OfficeInbox, SyncProblem } from './office-inbox';
import { OfficeLink } from './office-link';
import { OfficeSessions } from './office-sessions';
import type { CreateOfficeDto, DeviceDto, LogQueryDto, PairDto, ProblemQueryDto, ResolveDto } from './offices.dto';

const CODE_MINUTES = 30;
/** No 0/O or 1/I/L, because someone reads this aloud or copies it by hand. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = () => Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('').replace(/(.{4})(?=.)/g, '$1-');
const codeHash = (code: string) => sha256(code.toUpperCase().replace(/[^0-9A-Z]/g, ''));

/** Two missed reports in a row. */
const ONLINE_MS = 75_000;

const VIEW = {
  id: true, name: true, status: true, hostName: true, version: true, pairedAt: true, revokedAt: true, lastSeenAt: true, lastEventAt: true, lastSeq: true, appliedSeq: true, appliedAt: true, keyChangedAt: true, health: true, alerts: true, pairingExpiresAt: true, createdAt: true,
  branch: { select: { id: true, name: true } }, _count: { select: { devices: true, events: { where: { status: 'PROBLEM' } } } },
} satisfies Prisma.OfficeServerSelect;
type Row = Prisma.OfficeServerGetPayload<{ select: typeof VIEW }>;

const view = ({ _count, lastSeq, appliedSeq, ...s }: Row) => ({
  ...s, online: s.status === 'ACTIVE' && !!s.lastSeenAt && Date.now() - s.lastSeenAt.getTime() < ONLINE_MS, upToDate: appliedSeq >= lastSeq, changesWaiting: Math.max(0, lastSeq - appliedSeq), devices: _count.devices, problems: _count.events,
});

@Injectable()
export class OfficesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly feed: OfficeFeed,
    private readonly inbox: OfficeInbox,
    private readonly sessions: OfficeSessions,
    private readonly link: OfficeLink,
    private readonly events: EventBus,
  ) {}

  onModuleInit() {
    this.inbox.on('device.changed', async (tx, d, { server, at }) => {
      const seen = { kind: d.kind, adapter: d.adapter, capabilities: d.capabilities, simulated: d.simulated, state: d.state, detail: d.detail, stateAt: at };
      const known = await tx.device.findUnique({ where: { serverId_key: { serverId: server.id, key: d.deviceKey } } });
      // Reports can arrive out of order after an outage. An older one must not replace a newer one.
      if (known && known.stateAt > at) return;
      const row = known ? await tx.device.update({ where: { id: known.id }, data: seen }) : await tx.device.create({ data: { ...seen, serverId: server.id, key: d.deviceKey, name: d.name, purpose: this.likelyPurpose(d.kind) } });
      await this.events.publish(tx, 'office.refresh', server.organisationId, { kind: 'device', ids: [row.id] });
    });
  }

  private likelyPurpose = (kind: string) => (kind === 'PRINTER' ? 'PRINTING' : kind === 'CONTROLLER' ? 'DOOR' : kind === 'TERMINAL' ? 'ATTENDANCE' : 'NONE') as DeviceDto['purpose'];

  async list() {
    const rows = await this.prisma.officeServer.findMany({ where: { organisationId: RequestContext.actor().organisationId }, select: VIEW, orderBy: [{ status: 'asc' }, { name: 'asc' }] });
    return rows.map(view);
  }

  async get(id: string, db: Db = this.prisma) {
    const row = await db.officeServer.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, select: VIEW });
    if (!row) throw notFound('office server');
    return view(row);
  }

  create(dto: CreateOfficeDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findFirst({ where: { id: dto.branchId, organisationId, status: 'ACTIVE' } });
      if (!branch) throw chooseFromList('branchId', 'branch');
      if (await tx.officeServer.count({ where: { branchId: dto.branchId, status: { not: 'REVOKED' } } })) throw conflict(`${branch.name} already has an office server. Remove that one first.`, { branchId: 'This branch already has one.' });
      const { id } = await tx.officeServer.create({ data: { ...dto, organisationId } });
      await this.audit.record(tx, { action: 'office.created', targetType: 'office', targetId: id, targetLabel: dto.name, summary: `Added the office server ${dto.name} for ${branch.name}` });
      return { id, ...(await this.giveCode(tx, id)) };
    });
  }

  rename(id: string, name: string) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, tx);
      await tx.officeServer.update({ where: { id }, data: { name } });
      const changes = this.audit.diff({ Name: before.name }, { Name: name });
      if (changes.length) await this.audit.record(tx, { action: 'office.updated', targetType: 'office', targetId: id, targetLabel: name, summary: `Renamed the office server ${before.name}`, changes });
    });
  }

  /** For a first connection, or for a replacement computer. A connected server is cut off, because its key stops working. */
  async newPairingCode(id: string) {
    const out = await this.prisma.$transaction(async (tx) => {
      const s = await this.get(id, tx);
      if (s.status === 'REVOKED') throw conflict('This server was removed. Add a new one instead.');
      await tx.officeServer.update({ where: { id }, data: { status: 'WAITING', publicKey: null, nextPublicKey: null, appliedSeq: 0 } });
      await this.audit.record(tx, { action: 'office.code_created', targetType: 'office', targetId: id, targetLabel: s.name, summary: `Made a new pairing code for ${s.name}` });
      return this.giveCode(tx, id);
    });
    this.sessions.drop(id);
    return out;
  }

  /** The code is shown once. Only its hash is kept. */
  private async giveCode(tx: Db, id: string) {
    const code = newCode();
    const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
    await tx.officeServer.update({ where: { id }, data: { pairingHash: codeHash(code), pairingExpiresAt: expiresAt } });
    return { code, expiresAt };
  }

  /** Called by the office computer itself. A code works once. */
  pair(dto: PairDto): Promise<PairAnswer> {
    if (!isPublicKey(dto.publicKey)) throw invalid('That security key can’t be used.');
    const wrong = () => new AppError(HttpStatus.GONE, 'code_expired', 'That code isn’t right, or it has run out. Ask for a new one.');
    return this.prisma.$transaction(
      async (tx) => {
        const s = await tx.officeServer.findUnique({ where: { pairingHash: codeHash(dto.code) }, include: { branch: true } });
        if (!s || s.status !== 'WAITING' || !s.pairingExpiresAt || s.pairingExpiresAt <= new Date()) throw wrong();
        const { count } = await tx.officeServer.updateMany({ where: { id: s.id, pairingHash: s.pairingHash, status: 'WAITING' }, data: { status: 'ACTIVE', publicKey: dto.publicKey, pairingHash: null, pairingExpiresAt: null, hostName: dto.hostName, version: dto.version, pairedAt: new Date(), appliedSeq: 0 } });
        if (!count) throw wrong();
        await this.feed.refreshAll(tx, await tx.officeServer.findUniqueOrThrow({ where: { id: s.id } }));
        await this.audit.record(tx, { organisationId: s.organisationId, actor: { id: null, name: s.name }, action: 'office.paired', targetType: 'office', targetId: s.id, targetLabel: s.name, summary: `Connected ${s.name} from the computer ${dto.hostName}` });
        return { serverId: s.id, name: s.name, office: s.branch.name };
      },
      { timeout: 60_000 },
    );
  }

  async revoke(id: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const s = await this.get(id, tx);
      if (s.status === 'REVOKED') return;
      await tx.officeServer.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date(), publicKey: null, nextPublicKey: null, pairingHash: null, pairingExpiresAt: null } });
      await tx.officeCommand.updateMany({ where: { serverId: id, status: 'QUEUED' }, data: { status: 'EXPIRED', finishedAt: new Date(), detail: 'The server was removed.' } });
      await this.audit.record(tx, { action: 'office.revoked', targetType: 'office', targetId: id, targetLabel: s.name, summary: `Removed the office server ${s.name}`, changes: this.audit.diff({}, { Reason: reason }) });
    });
    this.sessions.drop(id);
  }

  async command(id: string, name: OfficeCommandName) {
    const row = await this.prisma.$transaction(async (tx) => {
      const s = await this.get(id, tx);
      if (s.status !== 'ACTIVE') throw conflict('This server isn’t connected to Korè Enterprise.');
      if (await tx.officeCommand.count({ where: { serverId: id, name, status: 'QUEUED', expiresAt: { gt: new Date() } } })) throw conflict('That request is already waiting.');
      const c = await tx.officeCommand.create({ data: { serverId: id, name, args: {}, requestedBy: RequestContext.actor().name, expiresAt: new Date(Date.now() + 15 * 60_000) } });
      await this.audit.record(tx, { action: 'office.command', targetType: 'office', targetId: id, targetLabel: s.name, summary: `Asked ${s.name} to: ${OFFICE_COMMANDS[name].label.toLowerCase()}` });
      return c;
    });
    await this.link.sendCommands(id).catch(() => undefined);
    return this.prisma.officeCommand.findUniqueOrThrow({ where: { id: row.id } });
  }

  async commands(id: string) {
    await this.get(id);
    return this.prisma.officeCommand.findMany({ where: { serverId: id }, orderBy: { createdAt: 'desc' }, take: 20 });
  }

  async devices(id: string) {
    await this.get(id);
    return this.prisma.device.findMany({ where: { serverId: id }, include: { location: { select: { id: true, name: true } } }, orderBy: { name: 'asc' } });
  }

  updateDevice(id: string, deviceId: string, dto: DeviceDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const s = await this.get(id, tx);
      const include = { location: { select: { id: true, name: true } } };
      const before = await tx.device.findFirst({ where: { id: deviceId, serverId: id }, include });
      if (!before) throw notFound('device');
      const fits: Record<string, DeviceDto['purpose'][]> = { READER: ['NONE', 'ATTENDANCE', 'BREAK', 'REGISTRATION'], TERMINAL: ['NONE', 'ATTENDANCE', 'BREAK'], PRINTER: ['NONE', 'PRINTING'], CONTROLLER: ['NONE', 'DOOR'] };
      if (!fits[before.kind]?.includes(dto.purpose)) throw invalid('This device can’t be used for that.', { purpose: 'Choose something this device can do.' });
      if (dto.locationId && !(await tx.location.count({ where: { id: dto.locationId, organisationId, branchId: s.branch.id } }))) throw chooseFromList('locationId', 'location at this office');
      const after = await tx.device.update({ where: { id: deviceId }, data: dto, include });
      const flat = (d: typeof before) => ({ Name: d.name, 'Used for': d.purpose, Location: d.location?.name, 'Turned on': d.enabled });
      const changes = this.audit.diff(flat(before), flat(after));
      if (changes.length) {
        await this.audit.record(tx, { action: 'device.updated', targetType: 'device', targetId: deviceId, targetLabel: after.name, summary: `Changed the device ${after.name} at ${s.branch.name}`, changes });
        await this.events.publish(tx, 'office.refresh', organisationId, { kind: 'device', ids: [deviceId] });
      }
      return after;
    });
  }

  async problems(id: string, q: ProblemQueryDto) {
    await this.get(id);
    const where: Prisma.OfficeInboxWhereInput = { serverId: id, status: q.status ?? { not: 'DONE' } };
    return paginate(q, (p) => this.prisma.officeInbox.findMany({ where, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.officeInbox.count({ where }));
  }

  resolve(id: string, eventId: string, dto: ResolveDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const s = await this.get(id, tx);
      const row = await tx.officeInbox.findFirst({ where: { id: eventId, serverId: id, status: 'PROBLEM' } });
      if (!row) throw conflict('This was already settled.');
      if (dto.decision === 'APPLY') {
        try {
          await this.inbox.apply(tx, row, await tx.officeServer.findUniqueOrThrow({ where: { id } }));
        } catch (e) {
          if (e instanceof SyncProblem) throw conflict(e.message);
          throw e;
        }
      }
      await tx.officeInbox.update({ where: { id: eventId }, data: { status: 'RESOLVED', resolution: `${dto.decision === 'APPLY' ? 'Accepted' : 'Ignored'}: ${dto.reason}`, resolvedBy: actor.name, resolvedAt: new Date() } });
      await this.audit.record(tx, { action: 'office.problem_settled', targetType: 'office', targetId: id, targetLabel: s.name, summary: `${dto.decision === 'APPLY' ? 'Accepted' : 'Ignored'} a record from ${s.name} that clashed`, changes: this.audit.diff({}, { Clash: row.problem, Reason: dto.reason }) });
    });
  }

  async logs(id: string, q: LogQueryDto) {
    await this.get(id);
    const where: Prisma.OfficeInboxWhereInput = {
      serverId: id, kind: 'log.written',
      AND: [q.level ? { data: { path: ['level'], equals: q.level } } : {}, q.search ? { data: { path: ['message'], string_contains: contains(q.search).contains, mode: 'insensitive' } } : {}],
    };
    return paginate(q, (p) => this.prisma.officeInbox.findMany({ where, select: { id: true, occurredAt: true, data: true }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.officeInbox.count({ where }));
  }
}
