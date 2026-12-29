import { Body, Controller, Get, Header, HttpCode, Injectable, Module, type OnModuleInit, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, ListQueryDto, paginate } from '../../common/pagination';
import { Choice, Day, Flag, Id, Ids, Text, Whole } from '../../common/validation/fields';
import { dayOrNull, isoDay, nameOf, toDay } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { ConductKind, type Prisma, ReviewStatus } from '../../generated/prisma/client';
import { AuditService } from '../audit-logs/audit.service';
import { employeesWithin } from '../employees/employee-scope';
import { Attachments } from '../files/files.module';
import { NotificationsService } from '../notifications/notifications.service';

export class CycleDto {
  @Text({ max: 80 }) name: string;
  @Day() from: string;
  @Day() to: string;
  @Day() dueOn: string;
  @Ids({ optional: true, max: 100, description: 'Leave empty for everyone.' }) departmentIds?: string[];
}
export class ReviewQueryDto extends ListQueryDto {
  @Id({ optional: true }) cycleId?: string | null;
  @Id({ optional: true }) employeeId?: string | null;
  @Choice(ReviewStatus, { optional: true }) status?: ReviewStatus | null;
  @Flag({ optional: true, description: 'Only the ones waiting for me.' }) mine?: boolean;
}
export class GoalDto {
  @Text({ max: 300 }) text: string;
  @Whole({ min: 0, max: 100 }) progress: number;
}
const Goals = () => (target: object, key: string) => {
  for (const d of [ApiProperty({ type: [GoalDto] }), IsArray(), ArrayMaxSize(20), ValidateNested({ each: true }), Type(() => GoalDto)]) d(target, key);
};
export class SelfReviewDto {
  @Text({ max: 5000 }) text: string;
  @Whole({ min: 1, max: 5 }) rating: number;
  @Goals() goals: GoalDto[];
  /** False keeps it as a draft. */
  @Flag() send: boolean;
}
export class ManagerReviewDto {
  @Text({ max: 5000 }) text: string;
  @Whole({ min: 1, max: 5 }) rating: number;
  @Text({ optional: true, max: 3000 }) nextSteps?: string | null;
  @Flag() send: boolean;
}
export class ReplyDto {
  @Text({ optional: true, max: 2000 }) reply?: string | null;
}
export class ConductDto {
  @Choice(ConductKind) kind: ConductKind;
  @Day() happenedOn: string;
  @Text({ min: 5, max: 5000 }) text: string;
}
export class OutcomeDto {
  @Text({ min: 3, max: 2000 }) outcome: string;
}
export class BenefitDto {
  @Text({ max: 120 }) name: string;
  @Text({ optional: true, max: 120 }) provider?: string | null;
  @Text({ optional: true, max: 80 }) reference?: string | null;
  @Day() startsOn: string;
  @Day({ optional: true }) endsOn?: string | null;
  @Text({ optional: true, max: 500 }) note?: string | null;
}

const REVIEW = { cycle: true, employee: { select: { id: true, firstName: true, lastName: true, userId: true, department: { select: { name: true } }, position: { select: { title: true } } } }, reviewer: { select: { id: true, firstName: true, lastName: true } }, goals: { orderBy: { order: 'asc' } } } satisfies Prisma.ReviewInclude;
type Row = Prisma.ReviewGetPayload<{ include: typeof REVIEW }>;

/** Appraisals: the employee writes about their own work, their manager answers, and both can read the result. */
@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notifications: NotificationsService) {}

  async cycles() {
    const rows = await this.prisma.reviewCycle.findMany({ where: { organisationId: RequestContext.actor().organisationId }, include: { reviews: { select: { status: true } } }, orderBy: { from: 'desc' }, take: 50 });
    return rows.map((c) => ({ id: c.id, name: c.name, from: isoDay(c.from), to: isoDay(c.to), dueOn: isoDay(c.dueOn), status: c.status, total: c.reviews.length, done: c.reviews.filter((r) => r.status === 'DONE' || r.status === 'SHARED').length }));
  }

  /** Opens a review for everyone working. The manager writes it, or the head of department when there is none. */
  start(dto: CycleDto) {
    const { organisationId } = RequestContext.actor();
    if (dto.to < dto.from) throw invalid('The end is before the start.', { to: 'Choose a later date.' });
    return this.prisma.$transaction(async (tx) => {
      const people = await tx.employee.findMany({ where: { organisationId, status: 'ACTIVE', ...(dto.departmentIds?.length && { departmentId: { in: dto.departmentIds } }) }, select: { id: true, userId: true, manager: { select: { userId: true } }, department: { select: { headUserId: true } } } });
      if (!people.length) throw invalid('Nobody works there yet.', { departmentIds: 'Choose another department.' });
      const c = await tx.reviewCycle.create({ data: { organisationId, name: dto.name, from: toDay(dto.from), to: toDay(dto.to), dueOn: toDay(dto.dueOn) } });
      const reviewer = (p: (typeof people)[number]) => [p.manager?.userId, p.department.headUserId].find((id) => id && id !== p.userId) ?? null;
      // Someone without an account can't write about themselves, so their manager starts.
      await tx.review.createMany({ data: people.map((p) => ({ cycleId: c.id, employeeId: p.id, reviewerId: reviewer(p), status: p.userId ? 'EMPLOYEE' : 'REVIEWER' })) });
      await this.notifications.notify(tx, people.map((p) => p.userId).filter((v): v is string => !!v), { category: 'reviews', title: `${dto.name} has started`, body: `Write about your work by ${dto.dueOn}.`, link: '/appraisals', dedupeKey: `${c.id}:start` });
      await this.audit.record(tx, { action: 'review_cycle.started', targetType: 'review_cycle', targetId: c.id, targetLabel: c.name, summary: `Started ${c.name} for ${people.length} ${people.length === 1 ? 'person' : 'people'}` });
      return { id: c.id, people: people.length };
    }, { timeout: 30_000 });
  }

  async end(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.reviewCycle.updateMany({ where: { id, organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' }, data: { status: 'ARCHIVED' } });
      if (!count) throw notFound('appraisal round');
      await this.audit.record(tx, { action: 'review_cycle.ended', targetType: 'review_cycle', targetId: id, summary: 'Closed an appraisal round' });
    });
  }

  private seen = (actor: Actor): Prisma.ReviewWhereInput => ({ cycle: { organisationId: actor.organisationId }, OR: [{ employee: employeesWithin(actor, 'reviews.view') }, { reviewerId: actor.userId }] });

  async list(q: ReviewQueryDto) {
    const actor = RequestContext.actor();
    const mine: Prisma.ReviewWhereInput = { cycle: { status: 'ACTIVE' }, OR: [{ status: 'EMPLOYEE', employee: { userId: actor.userId } }, { status: 'REVIEWER', reviewerId: actor.userId }, { status: 'SHARED', employee: { userId: actor.userId } }] };
    const where: Prisma.ReviewWhereInput = { AND: [this.seen(actor), { cycleId: q.cycleId ?? undefined, employeeId: q.employeeId ?? undefined, status: q.status ?? undefined }, q.mine ? mine : {}, ...(q.search ?? '').split(/\s+/).filter(Boolean).map((w) => ({ employee: { OR: [{ firstName: contains(w) }, { lastName: contains(w) }] } }))] };
    const page = await paginate(q, (p) => this.prisma.review.findMany({ where, include: REVIEW, orderBy: [{ cycle: { from: 'desc' } }, { employee: { firstName: 'asc' } }, { id: 'asc' }], ...p }), () => this.prisma.review.count({ where }));
    return { ...page, data: page.data.map((r) => this.view(r)) };
  }

  private async find(id: string, db: Db = this.prisma): Promise<Row> {
    const r = await db.review.findFirst({ where: { AND: [{ id }, this.seen(RequestContext.actor())] }, include: REVIEW });
    if (!r) throw notFound('appraisal');
    return r;
  }

  async get(id: string) {
    const actor = RequestContext.actor();
    const r = await this.find(id);
    const v = this.view(r);
    const own = r.employee.userId === actor.userId;
    // Drafts stay with whoever is writing them.
    const selfOpen = own || r.status !== 'EMPLOYEE';
    const managerOpen = r.status === 'SHARED' || r.status === 'DONE' || (!own && r.reviewerId === actor.userId);
    return { ...v, selfText: selfOpen ? r.selfText : null, selfRating: selfOpen ? r.selfRating : null, goals: selfOpen ? r.goals.map((g) => ({ text: g.text, progress: g.progress })) : [], text: managerOpen ? r.text : null, rating: managerOpen ? r.rating : null, nextSteps: managerOpen ? r.nextSteps : null, reply: r.reply, turn: this.turn(r, actor) };
  }

  private turn = (r: Row, actor: Actor) => (r.cycle.status !== 'ACTIVE' ? null : r.status === 'EMPLOYEE' && r.employee.userId === actor.userId ? 'WRITE' : r.status === 'REVIEWER' && r.reviewerId === actor.userId && r.employee.userId !== actor.userId ? 'ANSWER' : r.status === 'SHARED' && r.employee.userId === actor.userId ? 'CONFIRM' : null);
  private view = (r: Row) => ({
    id: r.id, cycle: { id: r.cycle.id, name: r.cycle.name, dueOn: isoDay(r.cycle.dueOn), open: r.cycle.status === 'ACTIVE' }, employee: { id: r.employee.id, firstName: r.employee.firstName, lastName: r.employee.lastName, department: r.employee.department.name, position: r.employee.position?.title ?? null }, reviewer: r.reviewer && { id: r.reviewer.id, name: nameOf(r.reviewer) }, status: r.status,
    rating: r.status === 'SHARED' || r.status === 'DONE' ? r.rating : null, sharedAt: r.sharedAt, finishedAt: r.finishedAt,
  });

  async write(id: string, dto: SelfReviewDto) {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.find(id, tx);
      if (this.turn(r, RequestContext.actor()) !== 'WRITE') throw forbidden('This isn’t yours to write now.');
      await tx.reviewGoal.deleteMany({ where: { reviewId: id } });
      await tx.review.update({ where: { id }, data: { selfText: dto.text, selfRating: dto.rating, status: dto.send ? 'REVIEWER' : 'EMPLOYEE', goals: { create: dto.goals.map((g, order) => ({ ...g, order })) } } });
      if (dto.send && r.reviewerId) await this.notifications.notify(tx, [r.reviewerId], { category: 'reviews', title: `${nameOf(r.employee)} is ready for you`, body: r.cycle.name, link: `/appraisals/${id}`, dedupeKey: `${id}:ready` });
    });
  }

  async answer(id: string, dto: ManagerReviewDto) {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.find(id, tx);
      if (this.turn(r, RequestContext.actor()) !== 'ANSWER') throw forbidden('This isn’t yours to write now.');
      const { send, ...data } = dto;
      await tx.review.update({ where: { id }, data: { ...data, ...(send && { status: r.employee.userId ? 'SHARED' : 'DONE', sharedAt: new Date(), finishedAt: r.employee.userId ? null : new Date() }) } });
      if (!send) return;
      await this.audit.record(tx, { action: 'review.shared', targetType: 'review', targetId: id, targetLabel: nameOf(r.employee), summary: `Finished ${nameOf(r.employee)}’s appraisal for ${r.cycle.name}` });
      if (r.employee.userId) await this.notifications.notify(tx, [r.employee.userId], { category: 'reviews', title: 'Your appraisal is ready', body: r.cycle.name, link: `/appraisals/${id}`, dedupeKey: `${id}:shared` });
    });
  }

  async confirm(id: string, dto: ReplyDto) {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.find(id, tx);
      if (this.turn(r, RequestContext.actor()) !== 'CONFIRM') throw forbidden('This isn’t yours to confirm now.');
      await tx.review.update({ where: { id }, data: { status: 'DONE', reply: dto.reply, finishedAt: new Date() } });
      if (r.reviewerId) await this.notifications.notify(tx, [r.reviewerId], { category: 'reviews', title: `${nameOf(r.employee)} read their appraisal`, body: r.cycle.name, link: `/appraisals/${id}`, dedupeKey: `${id}:done` });
    });
  }

  /** For someone whose manager changed, or who had none. */
  async setReviewer(id: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.find(id, tx);
      if (r.status === 'SHARED' || r.status === 'DONE') throw conflict('This appraisal is finished.');
      const u = await tx.user.findFirst({ where: { id: userId, organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' } });
      if (!u || u.id === r.employee.userId) throw invalid('Choose someone else.', { userId: 'Choose someone else.' });
      await tx.review.update({ where: { id }, data: { reviewerId: userId } });
      await this.audit.record(tx, { action: 'review.reviewer_changed', targetType: 'review', targetId: id, targetLabel: nameOf(r.employee), summary: `${nameOf(u)} will write ${nameOf(r.employee)}’s appraisal` });
    });
  }
}

export class ReviewerDto {
  @Id() userId: string;
}

const CONDUCT_WORDS: Record<ConductKind, string> = { NOTE: 'a note', QUERY: 'a query', VERBAL_WARNING: 'a verbal warning', WRITTEN_WARNING: 'a written warning', FINAL_WARNING: 'a final warning', COMMENDATION: 'a commendation' };

/** Conduct records and benefits for one employee. The audit log says that something was added, never what it said. */
@Injectable()
export class ConductService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notifications: NotificationsService, private readonly attachments: Attachments) {}

  onModuleInit() {
    this.attachments.register('conduct', async (actor, id) => {
      const c = await this.prisma.conductRecord.findUnique({ where: { id }, include: { employee: true } });
      const who = c && actor.permissions.has('conduct.view') && (await this.who(c.employeeId).catch(() => null));
      return who ? { change: actor.permissions.has('conduct.manage'), label: `${nameOf(who)}’s conduct record` } : null;
    });
  }

  private async who(id: string, db: Db = this.prisma) {
    const e = await db.employee.findFirst({ where: { AND: [{ id }, employeesWithin(RequestContext.actor(), 'conduct.view')] } });
    if (!e) throw notFound('employee');
    return e;
  }

  async list(employeeId: string) {
    const own = (await this.who(employeeId)).userId === RequestContext.actor().userId;
    const [conduct, benefits] = await Promise.all([this.prisma.conductRecord.findMany({ where: { employeeId, ...(own && { kind: { not: 'NOTE' } }) }, orderBy: [{ happenedOn: 'desc' }, { createdAt: 'desc' }] }), this.prisma.employeeBenefit.findMany({ where: { employeeId }, orderBy: { startsOn: 'desc' } })]);
    return { conduct: conduct.map((c) => ({ ...c, happenedOn: isoDay(c.happenedOn) })), benefits: benefits.map((b) => ({ ...b, startsOn: isoDay(b.startsOn), endsOn: isoDay(b.endsOn) })) };
  }

  async add(employeeId: string, dto: ConductDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const e = await this.who(employeeId, tx);
      if (e.userId === actor.userId) throw forbidden('Someone else has to add to your own record.');
      const c = await tx.conductRecord.create({ data: { ...dto, happenedOn: toDay(dto.happenedOn), employeeId, byName: actor.name } });
      await this.audit.record(tx, { action: 'conduct.added', targetType: 'employee', targetId: employeeId, targetLabel: nameOf(e), summary: `Added ${CONDUCT_WORDS[dto.kind]} to ${nameOf(e)}’s record` });
      // Internal notes are for HR. Everything else, the person has a right to know about.
      if (e.userId && dto.kind !== 'NOTE') await this.notifications.notify(tx, [e.userId], { category: 'people', title: dto.kind === 'COMMENDATION' ? 'You received a commendation' : 'HR added something to your record', link: `/people/${employeeId}?tab=conduct`, dedupeKey: `${c.id}:added` });
      return { id: c.id };
    });
  }

  async close(id: string, dto: OutcomeDto) {
    await this.prisma.$transaction(async (tx) => {
      const c = await tx.conductRecord.findUnique({ where: { id } });
      if (!c) throw notFound('record');
      const e = await this.who(c.employeeId, tx);
      if (e.userId === RequestContext.actor().userId) throw forbidden('Someone else has to close your own record.');
      const { count } = await tx.conductRecord.updateMany({ where: { id, closedAt: null }, data: { outcome: dto.outcome, closedAt: new Date() } });
      if (!count) throw conflict('This is already closed.');
      await this.audit.record(tx, { action: 'conduct.closed', targetType: 'employee', targetId: e.id, targetLabel: nameOf(e), summary: `Closed ${CONDUCT_WORDS[c.kind]} on ${nameOf(e)}’s record` });
    });
  }

  async saveBenefit(employeeId: string, id: string | null, dto: BenefitDto) {
    if (dto.endsOn && dto.endsOn < dto.startsOn) throw invalid('The end is before the start.', { endsOn: 'Choose a later date.' });
    await this.prisma.$transaction(async (tx) => {
      const e = await this.who(employeeId, tx);
      const data = { ...dto, startsOn: toDay(dto.startsOn), endsOn: dayOrNull(dto.endsOn) };
      if (id) {
        const { count } = await tx.employeeBenefit.updateMany({ where: { id, employeeId }, data });
        if (!count) throw notFound('benefit');
      } else await tx.employeeBenefit.create({ data: { ...data, employeeId } });
      await this.audit.record(tx, { action: id ? 'benefit.updated' : 'benefit.added', targetType: 'employee', targetId: employeeId, targetLabel: nameOf(e), summary: `${id ? 'Edited' : 'Added'} ${dto.name} for ${nameOf(e)}` });
    });
  }
}

@ApiTags('Appraisals')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('cycles')
  @RequirePermissions('reviews.view')
  cycles() {
    return this.reviews.cycles();
  }
  @Post('cycles')
  @RequirePermissions('reviews.manage')
  start(@Body() dto: CycleDto) {
    return this.reviews.start(dto);
  }
  @Post('cycles/:id/end')
  @HttpCode(204)
  @RequirePermissions('reviews.manage')
  end(@Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.end(id);
  }
  @Get()
  @RequirePermissions('reviews.view')
  list(@Query() q: ReviewQueryDto) {
    return this.reviews.list(q);
  }
  @Get(':id')
  @RequirePermissions('reviews.view')
  @Header('Cache-Control', 'private, no-store')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.get(id);
  }
  @Put(':id/self')
  @HttpCode(204)
  @RequirePermissions('reviews.view')
  write(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfReviewDto) {
    return this.reviews.write(id, dto);
  }
  @Put(':id/answer')
  @HttpCode(204)
  @RequirePermissions('reviews.view')
  answer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ManagerReviewDto) {
    return this.reviews.answer(id, dto);
  }
  @Post(':id/confirm')
  @HttpCode(204)
  @RequirePermissions('reviews.view')
  confirm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyDto) {
    return this.reviews.confirm(id, dto);
  }
  @Post(':id/reviewer')
  @HttpCode(204)
  @RequirePermissions('reviews.manage')
  reviewer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewerDto) {
    return this.reviews.setReviewer(id, dto.userId);
  }
}

@ApiTags('Conduct and benefits')
@Controller()
export class ConductController {
  constructor(private readonly conduct: ConductService) {}

  @Get('employees/:id/conduct')
  @RequirePermissions('conduct.view')
  @Header('Cache-Control', 'private, no-store')
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.conduct.list(id);
  }
  @Post('employees/:id/conduct')
  @RequirePermissions('conduct.manage')
  add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConductDto) {
    return this.conduct.add(id, dto);
  }
  @Post('conduct/:id/close')
  @HttpCode(204)
  @RequirePermissions('conduct.manage')
  close(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OutcomeDto) {
    return this.conduct.close(id, dto);
  }
  @Post('employees/:id/benefits')
  @HttpCode(204)
  @RequirePermissions('conduct.manage')
  addBenefit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BenefitDto) {
    return this.conduct.saveBenefit(id, null, dto);
  }
  @Put('employees/:id/benefits/:benefitId')
  @HttpCode(204)
  @RequirePermissions('conduct.manage')
  editBenefit(@Param('id', ParseUUIDPipe) id: string, @Param('benefitId', ParseUUIDPipe) benefitId: string, @Body() dto: BenefitDto) {
    return this.conduct.saveBenefit(id, benefitId, dto);
  }
}

@Module({ controllers: [ReviewsController, ConductController], providers: [ReviewsService, ConductService] })
export class PerformanceModule {}
