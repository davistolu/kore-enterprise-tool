import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, paginate } from '../../common/pagination';
import { numOrNull } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { ApprovalKind, Prisma } from '../../generated/prisma/client';
import { JobRunner } from '../../infrastructure/jobs/job-runner';
import { AuditService } from '../audit-logs/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { ApprovalsQueryDto, DecideDto } from './approvals.dto';

export interface NewApproval {
  kind: ApprovalKind;
  subjectId: string;
  title: string;
  detail?: string;
  amount?: number | null;
  link: string;
  departmentId?: string | null;
  categoryId?: string | null;
}
type Row = Prisma.ApprovalGetPayload<{ include: { steps: true } }>;
/** Runs in the same transaction as the last answer, so a record can never disagree with its approval. */
type Finish = (tx: Db, a: Row, note: string | null) => Promise<void>;

const REMIND_AFTER = 2 * 86_400_000;
const STEPS = { steps: { orderBy: { order: 'asc' } } } satisfies Prisma.ApprovalInclude;

/** One approval chain used by every module. Who answers is decided by rules an administrator can change. */
@Injectable()
export class ApprovalsService implements OnApplicationBootstrap {
  private readonly finishers = new Map<ApprovalKind, { approved: Finish; rejected: Finish }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly jobs: JobRunner,
  ) {}

  onApplicationBootstrap() {
    this.jobs.every('remind-approvals', 3_600_000, () => this.remind());
  }

  on(kind: ApprovalKind, approved: Finish, rejected: Finish) {
    this.finishers.set(kind, { approved, rejected });
  }

  /** Starts the chain. Steps with nobody to answer them are skipped and say so. */
  async start(tx: Db, a: NewApproval): Promise<Row> {
    const actor = RequestContext.actor();
    const rule = await this.rule(tx, actor, a);
    const steps: Prisma.ApprovalStepCreateWithoutApprovalInput[] = [];
    for (const [i, s] of (rule?.steps ?? []).entries()) {
      if (s.approver === 'ROLE') {
        steps.push({ order: i + 1, label: s.role!.name, role: { connect: { id: s.roleId! } } });
        continue;
      }
      const label = s.approver === 'MANAGER' ? 'Manager' : 'Head of department';
      const userId = await this.person(tx, actor, s.approver, a.departmentId);
      steps.push(userId ? { order: i + 1, label, user: { connect: { id: userId } } } : { order: i + 1, label, status: 'SKIPPED', note: `No other ${label.toLowerCase()} can answer` });
    }
    // With no rule, or a rule that finds nobody, a Super Administrator answers. Nothing is ever approved by default.
    if (!steps.some((s) => s.status !== 'SKIPPED')) {
      const admin = await tx.role.findFirstOrThrow({ where: { organisationId: actor.organisationId, isLocked: true } });
      steps.push({ order: steps.length + 1, label: admin.name, role: { connect: { id: admin.id } } });
    }
    const row = await tx.approval.create({ data: { organisationId: actor.organisationId, kind: a.kind, subjectId: a.subjectId, title: a.title, detail: a.detail, amount: a.amount, link: a.link, requestedById: actor.userId, requestedBy: actor.name, steps: { create: steps } }, include: STEPS });
    await this.next(tx, row.id);
    return row;
  }

  /** The matching rule with the most conditions. Between equals, the one for larger amounts. */
  private async rule(tx: Db, actor: Actor, a: NewApproval) {
    const roles = (await tx.userRole.findMany({ where: { userId: actor.userId }, select: { roleId: true } })).map((r) => r.roleId);
    const rules = await tx.approvalRule.findMany({ where: { organisationId: actor.organisationId, kind: a.kind, status: 'ACTIVE' }, include: { steps: { orderBy: { order: 'asc' }, include: { role: { select: { name: true } } } } } });
    const fits = rules.filter((r) => (r.minAmount === null || Number(a.amount ?? 0) >= Number(r.minAmount)) && (!r.departmentId || r.departmentId === a.departmentId) && (!r.categoryId || r.categoryId === a.categoryId) && (!r.requesterRoleId || roles.includes(r.requesterRoleId)));
    const weight = (r: (typeof rules)[number]) => [r.departmentId, r.categoryId, r.requesterRoleId].filter(Boolean).length;
    return fits.sort((x, y) => weight(y) - weight(x) || Number(y.minAmount ?? 0) - Number(x.minAmount ?? 0) || x.createdAt.getTime() - y.createdAt.getTime())[0];
  }

  /** Never the person asking. Their manager, or the head of the department paying. */
  private async person(tx: Db, actor: Actor, kind: 'MANAGER' | 'DEPARTMENT_HEAD', departmentId?: string | null) {
    const me = await tx.employee.findUnique({ where: { userId: actor.userId }, select: { manager: { select: { userId: true } } } });
    const head = departmentId ? (await tx.department.findUnique({ where: { id: departmentId }, select: { headUserId: true } }))?.headUserId : null;
    for (const id of kind === 'MANAGER' ? [me?.manager?.userId, head] : [head]) {
      if (id && id !== actor.userId && (await tx.user.count({ where: { id, status: 'ACTIVE' } }))) return id;
    }
    return null;
  }

  /** Opens the next step and tells whoever can answer it. Returns false when there are none left. */
  private async next(tx: Db, id: string): Promise<boolean> {
    const a = await tx.approval.findUniqueOrThrow({ where: { id }, include: STEPS });
    const step = a.steps.find((s) => s.status === 'COMING');
    if (!step) return false;
    await tx.approvalStep.update({ where: { id: step.id }, data: { status: 'WAITING', waitingFrom: new Date(), remindedAt: new Date() } });
    await this.tell(tx, a, step, `${step.id}:open`, `${a.requestedBy} needs your approval`);
    return true;
  }

  private async tell(tx: Db, a: Row, step: Row['steps'][number], dedupeKey: string, title: string) {
    const active = { status: 'ACTIVE' as const, id: { not: a.requestedById ?? undefined } };
    let people = step.userId ? await tx.user.findMany({ where: { AND: [active, { id: step.userId }] }, select: { id: true } }) : await tx.user.findMany({ where: { ...active, roles: { some: { roleId: step.roleId! } } }, select: { id: true } });
    // Nobody left who can answer, for example because they have gone. Super Administrators always can.
    if (!people.length) people = await tx.user.findMany({ where: { ...active, organisationId: a.organisationId, roles: { some: { role: { isLocked: true } } } }, select: { id: true } });
    await this.notifications.notify(tx, people.map((p) => p.id), { category: 'approvals', title, body: a.title, link: '/approvals?mine=true', dedupeKey });
  }

  /** What this person can answer now. Never their own request. */
  private async answerable(db: Db, actor: Actor): Promise<Prisma.ApprovalWhereInput> {
    const roleIds = (await db.userRole.findMany({ where: { userId: actor.userId }, select: { roleId: true } })).map((r) => r.roleId);
    const theirs: Prisma.ApprovalStepWhereInput = actor.isSuperAdmin ? {} : { OR: [{ userId: actor.userId }, { roleId: { in: roleIds } }] };
    return { status: 'WAITING', OR: [{ requestedById: null }, { requestedById: { not: actor.userId } }], steps: { some: { status: 'WAITING', ...theirs } } };
  }

  async list(q: ApprovalsQueryDto) {
    const actor = RequestContext.actor();
    const mine = await this.answerable(this.prisma, actor);
    const where: Prisma.ApprovalWhereInput = {
      AND: [
        { organisationId: actor.organisationId, kind: q.kind ?? undefined },
        q.mine ? mine : { OR: [mine, { requestedById: actor.userId }, { steps: { some: { decidedById: actor.userId } } }] },
        q.search ? { OR: [{ title: contains(q.search) }, { requestedBy: contains(q.search) }] } : {},
      ],
    };
    const page = await paginate(q, (p) => this.prisma.approval.findMany({ where, include: STEPS, orderBy: q.mine ? [{ createdAt: 'asc' }, { id: 'asc' }] : [{ createdAt: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.approval.count({ where }));
    const able = new Set((await this.prisma.approval.findMany({ where: { AND: [mine, { id: { in: page.data.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id));
    return { ...page, data: page.data.map((r) => this.view(r, able.has(r.id))) };
  }

  /** Every trip a record made through its chain, newest first. The caller has checked they may see the record. */
  async trail(subjectId: string) {
    const actor = RequestContext.actor();
    const rows = await this.prisma.approval.findMany({ where: { subjectId, organisationId: actor.organisationId }, include: STEPS, orderBy: { createdAt: 'desc' } });
    const mine = await this.answerable(this.prisma, actor);
    const able = new Set((await this.prisma.approval.findMany({ where: { AND: [mine, { subjectId }] }, select: { id: true } })).map((r) => r.id));
    return rows.map((r) => this.view(r, able.has(r.id)));
  }

  /** Lets approvers open a record their role wouldn't otherwise show them. */
  async involves(subjectId: string, db: Db = this.prisma) {
    const actor = RequestContext.actor();
    return (await db.approval.count({ where: { subjectId, organisationId: actor.organisationId, OR: [await this.answerable(db, actor), { requestedById: actor.userId }, { steps: { some: { decidedById: actor.userId } } }] } })) > 0;
  }

  private view = (r: Row, canDecide: boolean) => ({
    id: r.id, kind: r.kind, subjectId: r.subjectId, title: r.title, detail: r.detail, amount: numOrNull(r.amount), link: r.link, requestedBy: r.requestedBy, status: r.status, createdAt: r.createdAt, canDecide,
    steps: r.steps.map((s) => ({ id: s.id, label: s.label, status: s.status, decidedBy: s.decidedBy, decidedAt: s.decidedAt, note: s.note })),
  });

  async decide(id: string, dto: DecideDto) {
    const actor = RequestContext.actor();
    if (dto.decision === 'REJECTED' && !dto.note) throw invalid('Say why, so they know what to change.', { note: 'This is required.' });
    await this.prisma.$transaction(async (tx) => {
      // Two people can press the button together. The lock makes the second one see the first one's answer.
      await tx.$queryRaw`SELECT 1 FROM approvals WHERE id = ${id}::uuid FOR UPDATE`;
      const a = await tx.approval.findFirst({ where: { id, organisationId: actor.organisationId }, include: STEPS });
      if (!a || !(await this.involves(a.subjectId, tx))) throw notFound('request');
      if (a.status !== 'WAITING') throw conflict('This was already decided.');
      if (!(await tx.approval.count({ where: { AND: [{ id }, await this.answerable(tx, actor)] } }))) throw forbidden(a.requestedById === actor.userId ? 'Someone else has to approve your own request.' : 'This is waiting for someone else.');
      const step = a.steps.find((s) => s.status === 'WAITING')!;
      await tx.approvalStep.update({ where: { id: step.id }, data: { status: dto.decision, decidedById: actor.userId, decidedBy: actor.name, decidedAt: new Date(), note: dto.note } });
      const yes = dto.decision === 'APPROVED';
      await this.audit.record(tx, { action: yes ? 'approval.approved' : 'approval.rejected', targetType: a.kind.toLowerCase(), targetId: a.subjectId, targetLabel: a.title, summary: `${yes ? 'Approved' : 'Turned down'} ${a.title} as ${step.label}`, changes: this.audit.diff({}, { Note: dto.note }) });
      if (yes && (await this.next(tx, id))) return;
      await tx.approval.update({ where: { id }, data: { status: dto.decision, finishedAt: new Date() } });
      const finish = this.finishers.get(a.kind);
      if (!finish) throw new Error(`Nothing handles ${a.kind} approvals.`);
      await (yes ? finish.approved : finish.rejected)(tx, a, dto.note ?? null);
      if (a.requestedById) await this.notifications.notify(tx, [a.requestedById], { category: 'approvals', title: yes ? 'Approved' : 'Turned down', body: `${a.title}${dto.note ? `: ${dto.note}` : ''}`, link: a.link, dedupeKey: `${id}:done` });
    });
  }

  /** Called when the record itself is withdrawn. */
  async cancel(tx: Db, subjectId: string) {
    await tx.approvalStep.updateMany({ where: { approval: { subjectId, status: 'WAITING' }, status: { in: ['WAITING', 'COMING'] } }, data: { status: 'SKIPPED' } });
    await tx.approval.updateMany({ where: { subjectId, status: 'WAITING' }, data: { status: 'CANCELLED', finishedAt: new Date() } });
  }

  /** Nudges people every two days, so a request can't be forgotten. */
  async remind(now = new Date()) {
    const late = await this.prisma.approvalStep.findMany({ where: { status: 'WAITING', approval: { status: 'WAITING' }, remindedAt: { lt: new Date(now.getTime() - REMIND_AFTER) } }, include: { approval: { include: STEPS } }, take: 200 });
    for (const s of late) {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.approvalStep.updateMany({ where: { id: s.id, remindedAt: s.remindedAt }, data: { remindedAt: now } });
        if (count) await this.tell(tx, s.approval, s, `${s.id}:${now.toISOString().slice(0, 10)}`, `Still waiting for your approval`);
      });
    }
  }
}
