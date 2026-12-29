import { Injectable, type OnModuleInit } from '@nestjs/common';
import { CARD_TECHNOLOGIES, normaliseUid } from '@kore/contracts';
import { RequestContext } from '../../common/context/request-context';
import { conflict, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { CardStatus, Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { employeesWithin } from '../employees/employee-scope';
import { IdCardsService } from '../id-cards/id-cards.service';
import { OfficeFeed } from '../offices/office-feed';
import { type EventContext, OfficeInbox, SyncProblem } from '../offices/office-inbox';
import type { CardQueryDto } from './cards.dto';

const INCLUDE = { employee: { select: { id: true, firstName: true, lastName: true, staffNumber: true, status: true, department: { select: { id: true, name: true } }, branch: { select: { id: true, name: true } } } } } satisfies Prisma.CardInclude;
type Row = Prisma.CardGetPayload<{ include: typeof INCLUDE }>;
const holder = (c: { employee: { firstName: string; lastName: string } }) => `${c.employee.firstName} ${c.employee.lastName}`;
const view = (c: Row) => ({ ...c, assurance: CARD_TECHNOLOGIES[c.technology].assurance });

@Injectable()
export class CardsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly inbox: OfficeInbox,
    private readonly feed: OfficeFeed,
    private readonly idCards: IdCardsService,
  ) {}

  onModuleInit() {
    this.inbox.on('card.registered', (tx, d, ctx) => this.registered(tx, d, ctx));
    // A block made at an office always stands, even if the card changed here in the meantime.
    this.inbox.on('card.blocked', async (tx, d, { server }) => {
      const card = await tx.card.findFirst({ where: { id: d.cardId, organisationId: server.organisationId }, include: INCLUDE });
      if (!card) throw new SyncProblem('A card was blocked at the office, but the cloud has no record of it.');
      if (card.status !== 'ACTIVE') return;
      await tx.card.update({ where: { id: card.id }, data: { status: 'SUSPENDED', statusReason: d.reason } });
      await this.audit.record(tx, { organisationId: server.organisationId, actor: { id: d.by?.id ?? null, name: d.by?.name ?? server.name }, action: 'card.blocked', targetType: 'card', targetId: card.id, targetLabel: holder(card), summary: `Blocked ${holder(card)}’s card at ${server.name}`, changes: this.audit.diff({}, { Reason: d.reason }) });
      await this.refresh(tx, server.organisationId, [card.id]);
    });
  }

  private async registered(tx: Db, d: { cardId: string; uid: string; technology: keyof typeof CARD_TECHNOLOGIES; employeeId: string; replaces: string | null; by: { id: string; name: string } | null; simulated: boolean }, { at, server, approved }: EventContext) {
    const uid = normaliseUid(d.uid);
    // Until a person settles a clash, the office must not go on using the card.
    const clash = (why: string) => new SyncProblem(why, { kind: 'card', id: d.cardId });
    const employee = await tx.employee.findFirst({ where: { id: d.employeeId, organisationId: server.organisationId } });
    if (!uid || !employee) throw clash('The card or the employee isn’t recognised.');
    const name = `${employee.firstName} ${employee.lastName}`;
    if (employee.status === 'LEFT') throw clash(`${name} has left, so they can’t be given a card.`);
    const others = await tx.card.findMany({ where: { organisationId: server.organisationId, status: { not: 'REVOKED' }, OR: [{ uid }, { employeeId: d.employeeId }] }, include: INCLUDE });
    const expected = others.every((c) => c.id === d.replaces && c.employeeId === d.employeeId);
    if (!expected && !approved) {
      const same = others.find((c) => c.uid === uid && c.employeeId !== d.employeeId);
      throw clash(same ? `This card already belongs to ${holder(same)}.` : `${name} already has a card.`);
    }
    for (const c of others) await tx.card.update({ where: { id: c.id }, data: { status: 'REVOKED', statusReason: `Replaced when ${name} was given a card`, endedAt: at } });
    await tx.card.create({ data: { id: d.cardId, organisationId: server.organisationId, employeeId: d.employeeId, uid, technology: d.technology, simulated: d.simulated, registeredAt: at, registeredBy: d.by?.name ?? server.name, registeredIn: server.name } });
    await this.audit.record(tx, { organisationId: server.organisationId, actor: { id: d.by?.id ?? null, name: d.by?.name ?? server.name }, action: 'card.registered', targetType: 'card', targetId: d.cardId, targetLabel: name, summary: `Gave ${name} ${d.simulated ? 'a simulated card' : 'a staff card'} at ${server.name}` });
    await this.refresh(tx, server.organisationId, [d.cardId, ...others.map((c) => c.id)]);
  }

  list(q: CardQueryDto) {
    const where = this.where(q);
    const order = orderBy<Prisma.CardOrderByWithRelationInput>(q.sort, { registeredAt: (d) => ({ registeredAt: d }), employee: (d) => ({ employee: { firstName: d } }), status: (d) => ({ status: d }) }, 'registeredAt:desc');
    return paginate(q, async (p) => (await this.prisma.card.findMany({ where, include: INCLUDE, orderBy: order, ...p })).map(view), () => this.prisma.card.count({ where }));
  }

  async get(id: string) {
    return { ...view(await this.find(this.prisma, id)), offices: await this.feed.delivery(this.prisma, 'card', id) };
  }

  /** Every change here reaches each office as soon as it is connected. Until then it shows as waiting. */
  async setStatus(id: string, to: CardStatus, reason: string, alsoIdCard: boolean) {
    const allowed: Record<CardStatus, CardStatus[]> = { ACTIVE: ['SUSPENDED', 'REVOKED'], SUSPENDED: ['ACTIVE', 'REVOKED'], REVOKED: [] };
    const words: Record<CardStatus, string> = { ACTIVE: 'Turned on', SUSPENDED: 'Suspended', REVOKED: 'Cancelled' };
    await this.prisma.$transaction(async (tx) => {
      const card = await this.find(tx, id);
      if (!allowed[card.status].includes(to)) throw conflict(card.status === 'REVOKED' ? 'This card was cancelled for good. Register a card again at the office.' : 'This card already has that status.');
      if (to === 'ACTIVE' && card.employee.status === 'LEFT') throw conflict('This person has left.');
      await tx.card.update({ where: { id }, data: { status: to, statusReason: reason, endedAt: to === 'REVOKED' ? new Date() : null } });
      await this.audit.record(tx, { action: `card.${to.toLowerCase()}`, targetType: 'card', targetId: id, targetLabel: holder(card), summary: `${words[to]} ${holder(card)}’s card`, changes: this.audit.diff({}, { Reason: reason }) });
      if (to === 'REVOKED' && alsoIdCard) await this.idCards.cancelFor(tx, card.employeeId, reason);
      await this.refresh(tx, RequestContext.actor().organisationId, [id]);
    });
  }

  private refresh = (tx: Db, organisationId: string, ids: string[]) => this.events.publish(tx, 'office.refresh', organisationId, { kind: 'card', ids });

  private async find(db: Db, id: string): Promise<Row> {
    const card = await db.card.findFirst({ where: { id, employee: employeesWithin(RequestContext.actor(), 'cards.view') }, include: INCLUDE });
    if (!card) throw notFound('card');
    return card;
  }

  private where(q: CardQueryDto): Prisma.CardWhereInput {
    const uid = q.search ? normaliseUid(q.search) : null;
    return {
      employee: employeesWithin(RequestContext.actor(), 'cards.view'), status: q.status ?? undefined, employeeId: q.employeeId ?? undefined,
      ...(q.search && { OR: [{ employee: { AND: q.search.split(/\s+/).map((w) => ({ OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { staffNumber: contains(w) }] })) } }, ...(uid ? [{ uid }] : [])] }),
    };
  }
}
