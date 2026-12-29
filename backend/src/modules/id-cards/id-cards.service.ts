import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { conflict, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit-logs/audit.service';
import { employeesWithin } from '../employees/employee-scope';
import { PhotosService } from '../employees/photos';
import { DEFAULT_TEMPLATE, type Side, TEMPLATES } from './card-art';
import type { CreateIdCardDto, IdCardQueryDto } from './id-cards.dto';

const INCLUDE = {
  employee: { select: { id: true, firstName: true, middleName: true, lastName: true, staffNumber: true, status: true, photoAt: true, position: { select: { title: true } }, department: { select: { name: true } }, branch: { select: { id: true, name: true } } } },
  printJobs: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true, detail: true, simulated: true, createdAt: true, finishedAt: true } },
} satisfies Prisma.IdCardInclude;
type Row = Prisma.IdCardGetPayload<{ include: typeof INCLUDE }>;

/** No letters or numbers that look alike, in case someone has to read it out. 24 of them can't be guessed. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const newCode = () => Array.from({ length: 24 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
const printedName = (e: { firstName: string; middleName: string | null; lastName: string }) => [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ');
/** Addresses only this computer can open. A phone scanning such a code gets nowhere. */
const ONLY_HERE = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/;

export type CheckState = 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | 'SUSPENDED';

@Injectable()
export class IdCardsService {
  readonly checkBase: string;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly photos: PhotosService,
    @Inject(ENV) env: Env,
  ) {
    this.checkBase = (env.ID_CHECK_URL ?? env.WEB_URL).replace(/\/+$/, '');
  }

  private get organisationId() {
    return RequestContext.actor().organisationId;
  }
  private checkUrl = (code: string) => `${this.checkBase}/id/${code}`;

  private view({ code, ...c }: Row) {
    const e = c.employee;
    const changed = [printedName(e) !== c.name && 'name', (e.position?.title ?? null) !== c.position && 'job position', e.department.name !== c.department && 'department', e.staffNumber !== c.staffNumber && 'staff number', e.photoAt && e.photoAt > c.createdAt && 'photo'].filter(Boolean);
    return {
      ...c, checkUrl: this.checkUrl(code), expired: c.validUntil < today(), lastPrint: c.printJobs[0] ?? null, printJobs: undefined,
      /** What has changed on the person's record since this card was made. */
      changed: c.status === 'ACTIVE' ? changed : [],
      phonesCanOpen: !ONLY_HERE.test(new URL(this.checkBase).host),
    };
  }

  list(q: IdCardQueryDto) {
    const where: Prisma.IdCardWhereInput = {
      organisationId: this.organisationId, employee: employeesWithin(RequestContext.actor(), 'cards.view'), status: q.status ?? undefined, employeeId: q.employeeId ?? undefined,
      AND: (q.search ?? '').split(/\s+/).filter(Boolean).map((w) => ({ OR: [{ name: contains(w) }, { staffNumber: contains(w) }, { position: contains(w) }, { department: contains(w) }] })),
    };
    const order = orderBy<Prisma.IdCardOrderByWithRelationInput>(q.sort, { createdAt: (d) => ({ createdAt: d }), name: (d) => ({ name: d }), validUntil: (d) => ({ validUntil: d }) }, 'createdAt:desc');
    return paginate(q, async (p) => (await this.prisma.idCard.findMany({ where, include: INCLUDE, orderBy: order, ...p })).map((r) => this.view(r)), () => this.prisma.idCard.count({ where }));
  }

  templates = () => Object.entries(TEMPLATES).map(([key, t]) => ({ key, label: t.label }));

  async get(id: string) {
    return this.view(await this.find(this.prisma, id));
  }

  /** Makes a card with its own QR code. Any earlier card stops being good at the same moment. */
  async create(dto: CreateIdCardDto) {
    const actor = RequestContext.actor();
    const validUntil = new Date(`${dto.validUntil}T00:00:00Z`);
    if (validUntil <= today()) throw invalid('Choose a later date.', { validUntil: 'Choose a date after today.' });
    if (validUntil.getTime() > Date.now() + 10 * 366 * 86_400_000) throw invalid('Choose an earlier date.', { validUntil: 'A card can be good for up to 10 years.' });
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.employee.findFirst({ where: { AND: [{ id: dto.employeeId }, employeesWithin(actor, 'cards.view')] }, include: { department: true, position: true } });
      if (!e) throw notFound('employee');
      // One at a time for each person, so two people pressing the button can't leave two good cards.
      await tx.$queryRaw`SELECT 1 FROM employees WHERE id = ${e.id}::uuid FOR UPDATE`;
      if (e.status === 'LEFT') throw conflict(`${e.firstName} has left, so they can’t be given an ID card.`);
      if (!e.photoAt) throw conflict(`Add ${e.firstName}’s passport photo first. It goes on the card.`);
      const name = printedName(e);
      const { count: replaced } = await tx.idCard.updateMany({ where: { employeeId: e.id, status: 'ACTIVE' }, data: { status: 'CANCELLED', statusReason: 'Replaced by a new card', endedAt: new Date() } });
      const row = await tx.idCard.create({ data: { organisationId: actor.organisationId, employeeId: e.id, code: newCode(), template: dto.template ?? DEFAULT_TEMPLATE, name, staffNumber: e.staffNumber, position: e.position?.title ?? null, department: e.department.name, validUntil, issuedBy: actor.name }, include: INCLUDE });
      await this.audit.record(tx, { action: 'id_card.made', targetType: 'id_card', targetId: row.id, targetLabel: name, summary: `Made ${replaced ? 'a new ID card' : 'an ID card'} for ${name}`, changes: this.audit.diff({}, { 'Valid until': dto.validUntil }) });
      return this.view(row);
    });
  }

  async cancel(id: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const c = await this.find(tx, id);
      if (c.status === 'CANCELLED') throw conflict('This card is already cancelled.');
      await this.end(tx, [c], reason);
    });
  }

  /** For when their staff card is cancelled: it is usually the same piece of plastic. */
  async cancelFor(tx: Db, employeeId: string, reason: string) {
    await this.end(tx, await tx.idCard.findMany({ where: { employeeId, status: 'ACTIVE' } }), reason);
  }

  private async end(tx: Db, cards: { id: string; name: string; organisationId: string }[], reason: string) {
    for (const c of cards) {
      await tx.idCard.update({ where: { id: c.id }, data: { status: 'CANCELLED', statusReason: reason, endedAt: new Date() } });
      const who = RequestContext.get()?.actor;
      await this.audit.record(tx, { organisationId: c.organisationId, actor: who ? undefined : { id: null, name: 'Korè Enterprise' }, action: 'id_card.cancelled', targetType: 'id_card', targetId: c.id, targetLabel: c.name, summary: `Cancelled ${c.name}’s ID card`, changes: this.audit.diff({}, { Reason: reason }) });
    }
  }

  async picture(id: string, side: Side) {
    return this.render(await this.find(this.prisma, id), side);
  }

  async render(c: { code: string; template: string; name: string; staffNumber: string; position: string | null; department: string; employeeId: string }, side: Side): Promise<Buffer> {
    const t = TEMPLATES[c.template] ?? TEMPLATES[DEFAULT_TEMPLATE];
    if (side === 'BACK') return t.back();
    const face = await this.photos.load(this.prisma, c.employeeId, 'face');
    if (!face) throw conflict('This person’s passport photo is missing. Add it again first.');
    return t.front({ ...c, checkUrl: this.checkUrl(c.code), face });
  }

  async find(db: Db, id: string): Promise<Row> {
    const row = await db.idCard.findFirst({ where: { id, employee: employeesWithin(RequestContext.actor(), 'cards.view') }, include: INCLUDE });
    if (!row) throw notFound('ID card');
    return row;
  }

  /**
   * What anyone who scans the code is told. Someone holding a good card can already read these details on it,
   * so showing them lets a guard compare. For a card that isn't good, no details about the person are given.
   */
  async check(code: string) {
    const c = await this.known(code);
    const organisation = c.employee.organisation.name;
    if (c.state !== 'ACTIVE') return { state: c.state, organisation, name: null, staffNumber: null, position: null, department: null, validUntil: null };
    return { state: c.state, organisation, name: c.name, staffNumber: c.staffNumber, position: c.position, department: c.department, validUntil: c.validUntil };
  }

  async checkPhoto(code: string) {
    const c = await this.known(code);
    const face = c.state === 'ACTIVE' ? await this.photos.load(this.prisma, c.employeeId, 'face') : null;
    if (!face) throw notFound('photo');
    return face;
  }

  private async known(code: string) {
    const c = /^[A-Z0-9]{24}$/.test(code) ? await this.prisma.idCard.findUnique({ where: { code }, include: { employee: { select: { status: true, organisation: { select: { name: true } }, cards: { where: { status: { not: 'REVOKED' } }, select: { status: true } } } } } }) : null;
    if (!c) throw notFound('ID card');
    const { status, cards } = c.employee;
    const state: CheckState = c.status === 'CANCELLED' || status === 'LEFT' ? 'CANCELLED' : c.validUntil < today() ? 'EXPIRED' : status === 'SUSPENDED' || cards.some((k) => k.status === 'SUSPENDED') ? 'SUSPENDED' : 'ACTIVE';
    return { ...c, state };
  }
}
