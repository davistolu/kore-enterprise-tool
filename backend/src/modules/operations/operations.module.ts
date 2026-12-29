import { Body, Controller, Get, HttpCode, Injectable, Logger, Module, type OnApplicationBootstrap, type OnModuleInit, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiTags, PartialType } from '@nestjs/swagger';
import { addDays, localDay } from '@kore/contracts';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, ListQueryDto, orderBy, paginate } from '../../common/pagination';
import { Choice, Day, Flag, Id, Text, Whole } from '../../common/validation/fields';
import { dayOrNull, isoDay, nameOf, nextNumber, toDay } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { ChecklistUse, Every, type Prisma, TaskKind, TaskPriority, TaskStatus } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { JobRunner } from '../../infrastructure/jobs/job-runner';
import { AuditService } from '../audit-logs/audit.service';
import { Attachments } from '../files/files.module';
import { nextDate } from '../finance/recurring';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';

export class TaskQueryDto extends ListQueryDto {
  @Choice(TaskStatus, { optional: true }) status?: TaskStatus | null;
  @Choice(TaskKind, { optional: true }) kind?: TaskKind | null;
  @Choice(TaskPriority, { optional: true }) priority?: TaskPriority | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Id({ optional: true }) assetId?: string | null;
  @Flag({ optional: true }) mine?: boolean;
  @Flag({ optional: true, description: 'Not finished yet.' }) open?: boolean;
  @Flag({ optional: true }) overdue?: boolean;
}
export class CreateTaskDto {
  @Choice(TaskKind) kind: TaskKind;
  @Text({ max: 150 }) title: string;
  @Text({ optional: true, max: 4000 }) detail?: string | null;
  @Choice(TaskPriority) priority: TaskPriority;
  @Id({ description: 'Who deals with it.' }) departmentId: string;
  @Id({ optional: true }) assigneeId?: string | null;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) assetId?: string | null;
  @Day({ optional: true }) dueOn?: string | null;
}
export class UpdateTaskDto extends PartialType(CreateTaskDto) {}
export class TaskStatusDto {
  @Choice(TaskStatus) to: TaskStatus;
  @Text({ optional: true, max: 1000 }) note?: string | null;
}
export class CommentDto {
  @Text({ max: 2000 }) text: string;
}
export class TickDto {
  @Flag() done: boolean;
}
export class ChecklistStepDto {
  @Text({ max: 200 }) text: string;
}
export class ChecklistDto {
  @Text({ max: 100 }) name: string;
  @Choice(ChecklistUse) use: ChecklistUse;
  @Id() departmentId: string;
  @Choice(Every, { optional: true }) every?: Every | null;
  @Day({ optional: true }) nextOn?: string | null;
  @Whole({ min: 0, max: 365 }) daysToFinish: number;
  @ApiProperty({ type: [ChecklistStepDto] })
  @IsArray({ message: 'Add at least one step.' })
  @ArrayMinSize(1, { message: 'Add at least one step.' })
  @ArrayMaxSize(50, { message: 'Use 50 steps or fewer.' })
  @ValidateNested({ each: true })
  @Type(() => ChecklistStepDto)
  steps: ChecklistStepDto[];
}

const REF = { select: { id: true, name: true } } as const;
const PERSON = { select: { id: true, firstName: true, lastName: true } } as const;
const VIEW = { department: { select: { id: true, name: true, headUserId: true } }, branch: REF, assignee: PERSON, asset: { select: { id: true, tag: true, name: true } }, about: PERSON, checks: { orderBy: { order: 'asc' } }, _count: { select: { comments: true } } } satisfies Prisma.TaskInclude;
type Row = Prisma.TaskGetPayload<{ include: typeof VIEW }>;
const NOBODY = '00000000-0000-0000-0000-000000000000';
const WORDS: Record<TaskStatus, string> = { TO_DO: 'To do', DOING: 'In progress', DONE: 'Done', CANCELLED: 'Cancelled' };
const System = { id: null, name: 'Korè Enterprise' };

@Injectable()
export class TasksService implements OnModuleInit, OnApplicationBootstrap {
  private readonly log = new Logger('Tasks');
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly events: EventBus,
    private readonly jobs: JobRunner,
    private readonly attachments: Attachments,
  ) {}

  onModuleInit() {
    this.attachments.register('task', async (actor, id) => {
      const t = await this.find(id).catch(() => null);
      return t && { change: this.mayWork(actor, t) || t.createdById === actor.userId, label: t.number };
    });
    this.events.on('employee.added', 'joining-tasks', ({ employeeId }, _e, tx) => this.fromChecklists(tx, 'JOINING', employeeId));
    this.events.on('employee.status_changed', 'leaving-tasks', async (p, _e, tx) => {
      if (p.to !== 'LEFT') return;
      await this.fromChecklists(tx, 'LEAVING', p.employeeId);
      await this.collectAssets(tx, p.employeeId);
    });
  }
  onApplicationBootstrap() {
    this.jobs.every('late-tasks', 3_600_000, () => this.escalate());
    this.jobs.every('repeating-checklists', 3_600_000, () => this.repeat());
  }

  /** What they made or were given, and what their department deals with if their role reaches that far. */
  static seen(actor: Actor): Prisma.TaskWhereInput {
    const org = { organisationId: actor.organisationId };
    const own = [{ assigneeId: actor.userId }, { createdById: actor.userId }];
    switch (actor.permissions.get('tasks.view')) {
      case 'ALL': return org;
      case 'BRANCH': return { ...org, OR: [...own, { branchId: actor.branchId ?? NOBODY }] };
      case 'DEPARTMENT': return { ...org, OR: [...own, { departmentId: actor.departmentId ?? NOBODY }] };
      default: return { ...org, OR: own };
    }
  }
  private mayManage(actor: Actor, t: Row) {
    const scope = actor.permissions.get('tasks.manage');
    return scope === 'ALL' || t.department.headUserId === actor.userId || (scope === 'DEPARTMENT' && t.departmentId === actor.departmentId) || (scope === 'BRANCH' && !!t.branchId && t.branchId === actor.branchId);
  }
  private mayWork = (actor: Actor, t: Row) => t.assigneeId === actor.userId || this.mayManage(actor, t);
  private today = async (organisationId: string) => localDay(new Date(), (await this.prisma.organisation.findUniqueOrThrow({ where: { id: organisationId }, select: { timezone: true } })).timezone);

  async list(q: TaskQueryDto) {
    const actor = RequestContext.actor();
    const today = await this.today(actor.organisationId);
    const open: Prisma.TaskWhereInput = { status: { in: ['TO_DO', 'DOING'] } };
    const where: Prisma.TaskWhereInput = {
      AND: [
        TasksService.seen(actor), { status: q.status ?? undefined, kind: q.kind ?? undefined, priority: q.priority ?? undefined, departmentId: q.departmentId ?? undefined, assetId: q.assetId ?? undefined }, q.mine ? { assigneeId: actor.userId } : {}, q.open ? open : {}, q.overdue ? { ...open, dueOn: { lt: toDay(today) } } : {},
        q.search ? { OR: [{ number: contains(q.search) }, { title: contains(q.search) }] } : {},
      ],
    };
    const page = await paginate(q, (p) => this.prisma.task.findMany({ where, include: VIEW, orderBy: orderBy<Prisma.TaskOrderByWithRelationInput>(q.sort, { number: (d) => ({ number: d }), title: (d) => ({ title: d }), dueOn: (d) => ({ dueOn: { sort: d as 'asc', nulls: 'last' } }), priority: (d) => ({ priority: d }) }, 'dueOn:asc'), ...p }), () => this.prisma.task.count({ where }));
    return { ...page, data: page.data.map((t) => this.view(t, today)) };
  }

  private view = (t: Row, today: string) => ({
    id: t.id, number: t.number, kind: t.kind, title: t.title, priority: t.priority, status: t.status, department: { id: t.department.id, name: t.department.name }, branch: t.branch, assignee: t.assignee && { id: t.assignee.id, name: nameOf(t.assignee) }, asset: t.asset, about: t.about && { id: t.about.id, name: nameOf(t.about) },
    dueOn: isoDay(t.dueOn), overdue: !!t.dueOn && isoDay(t.dueOn)! < today && (t.status === 'TO_DO' || t.status === 'DOING'), escalated: !!t.escalatedAt, createdBy: t.createdBy, createdAt: t.createdAt, finishedAt: t.finishedAt, steps: t.checks.length, stepsDone: t.checks.filter((c) => c.doneAt).length, comments: t._count.comments,
  });

  private async find(id: string, db: Db = this.prisma): Promise<Row> {
    const t = await db.task.findFirst({ where: { AND: [{ id }, TasksService.seen(RequestContext.actor())] }, include: VIEW });
    if (!t) throw notFound('task');
    return t;
  }

  async get(id: string) {
    const actor = RequestContext.actor();
    const t = await this.find(id);
    const comments = await this.prisma.taskComment.findMany({ where: { taskId: id }, orderBy: { createdAt: 'asc' } });
    return { ...this.view(t, await this.today(actor.organisationId)), detail: t.detail, checks: t.checks, comments, canWork: this.mayWork(actor, t), canManage: this.mayManage(actor, t), canCancel: this.mayManage(actor, t) || t.createdById === actor.userId };
  }

  private async check(tx: Db, dto: UpdateTaskDto) {
    const actor = RequestContext.actor();
    const { organisationId } = actor;
    if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('departmentId', 'department');
    if (dto.assigneeId && !(await tx.user.count({ where: { id: dto.assigneeId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('assigneeId', 'person');
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('branchId', 'branch');
    if (dto.assetId && !(await tx.asset.count({ where: { id: dto.assetId, organisationId } }))) throw chooseFromList('assetId', 'asset');
  }

  /** The person it was given to, or the head of the department when nobody was chosen. */
  private async tell(tx: Db, t: { id: string; title: string; number: string; assigneeId: string | null; departmentId: string }, by: string | null) {
    const to = t.assigneeId ?? (await tx.department.findUnique({ where: { id: t.departmentId } }))?.headUserId;
    if (to && to !== by) await this.notifications.notify(tx, [to], { category: 'tasks', title: t.assigneeId ? 'You were given a task' : 'New task for your department', body: `${t.number}: ${t.title}`, link: `/tasks/${t.id}`, dedupeKey: `${t.id}:to:${to}` });
  }

  create(dto: CreateTaskDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, dto);
      const t = await tx.task.create({ data: { ...dto, dueOn: dayOrNull(dto.dueOn), organisationId: actor.organisationId, number: await nextNumber(tx, actor.organisationId, 'TSK'), createdById: actor.userId, createdBy: actor.name } });
      await this.tell(tx, t, actor.userId);
      if (dto.kind === 'INCIDENT') await this.audit.record(tx, { action: 'incident.reported', targetType: 'task', targetId: t.id, targetLabel: t.number, summary: `Reported an incident: ${t.title}` });
      return { id: t.id, number: t.number };
    });
  }

  async update(id: string, dto: UpdateTaskDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const t = await this.find(id, tx);
      if (!this.mayManage(actor, t) && !(t.createdById === actor.userId && t.status === 'TO_DO')) throw forbidden('Only the department’s manager can change this now.');
      if (t.status === 'DONE' || t.status === 'CANCELLED') throw conflict('This is finished. Open it again before editing.');
      await this.check(tx, dto);
      // A new date gives people a fresh start before it is escalated again.
      const row = await tx.task.update({ where: { id }, data: { ...dto, dueOn: dayOrNull(dto.dueOn), ...(dto.dueOn !== undefined && { escalatedAt: null }) }, include: VIEW });
      if (row.assigneeId !== t.assigneeId || row.departmentId !== t.departmentId) await this.tell(tx, row, actor.userId);
      const say = (x: Row) => [x.assignee && nameOf(x.assignee), x.department.name, isoDay(x.dueOn), x.priority];
      const moved = say(t).some((v, i) => v !== say(row)[i]);
      if (moved) await tx.taskComment.create({ data: { taskId: id, byName: actor.name, text: `Changed to: ${[row.assignee ? nameOf(row.assignee) : 'nobody yet', row.department.name, `${row.priority.toLowerCase()} priority`, row.dueOn && `due ${isoDay(row.dueOn)}`].filter(Boolean).join(', ')}` } });
    });
  }

  async setStatus(id: string, dto: TaskStatusDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM tasks WHERE id = ${id}::uuid FOR UPDATE`;
      const t = await this.find(id, tx);
      const may = dto.to === 'CANCELLED' ? this.mayManage(actor, t) || t.createdById === actor.userId : this.mayWork(actor, t);
      if (!may) throw forbidden('Only the person doing this, or their manager, can change it.');
      if (t.status === dto.to) return;
      const left = t.checks.filter((c) => !c.doneAt).length;
      if (dto.to === 'DONE' && left) throw conflict(`${left} ${left === 1 ? 'step is' : 'steps are'} not ticked yet.`);
      if (dto.to === 'CANCELLED' && !dto.note) throw invalid('Say why.', { note: 'This is required.' });
      const over = dto.to === 'DONE' || dto.to === 'CANCELLED';
      await tx.task.update({ where: { id }, data: { status: dto.to, finishedAt: over ? new Date() : null, ...(dto.to === 'DOING' && !t.assigneeId && { assigneeId: actor.userId }) } });
      await tx.taskComment.create({ data: { taskId: id, byName: actor.name, text: `${WORDS[dto.to]}${dto.note ? `: ${dto.note}` : ''}` } });
      if (over && t.createdById && t.createdById !== actor.userId) await this.notifications.notify(tx, [t.createdById], { category: 'tasks', title: `${t.title} is ${dto.to === 'DONE' ? 'done' : 'cancelled'}`, body: dto.note ?? t.number, link: `/tasks/${id}`, dedupeKey: `${id}:${dto.to}:${Date.now()}` });
    });
  }

  async comment(id: string, text: string) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const t = await this.find(id, tx);
      const c = await tx.taskComment.create({ data: { taskId: id, text, byName: actor.name } });
      await this.notifications.notify(tx, [...new Set([t.createdById, t.assigneeId])].filter((v): v is string => !!v && v !== actor.userId), { category: 'tasks', title: `${actor.name} commented on ${t.number}`, body: text.slice(0, 140), link: `/tasks/${id}`, dedupeKey: c.id });
    });
  }

  async tick(id: string, checkId: string, done: boolean) {
    const actor = RequestContext.actor();
    const t = await this.find(id);
    if (!this.mayWork(actor, t)) throw forbidden('Only the person doing this, or their manager, can tick steps.');
    if (t.status === 'DONE' || t.status === 'CANCELLED') throw conflict('This task is finished.');
    const { count } = await this.prisma.taskCheck.updateMany({ where: { id: checkId, taskId: id }, data: done ? { doneAt: new Date(), doneBy: actor.name } : { doneAt: null, doneBy: null } });
    if (!count) throw notFound('step');
  }

  // ---- Checklists

  async checklists() {
    const rows = await this.prisma.checklist.findMany({ where: { organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' }, include: { department: REF, steps: { orderBy: { order: 'asc' } } }, orderBy: [{ use: 'asc' }, { name: 'asc' }] });
    return rows.map((c) => ({ ...c, nextOn: isoDay(c.nextOn), steps: c.steps.map((s) => ({ text: s.text })) }));
  }

  async saveChecklist(id: string | null, dto: ChecklistDto) {
    const { organisationId } = RequestContext.actor();
    if (dto.use === 'REPEATING' && (!dto.every || !dto.nextOn)) throw invalid('Choose how often, and when it starts.', { every: 'Choose one.', nextOn: 'Choose a date.' });
    await this.prisma.$transaction(async (tx) => {
      await this.check(tx, { departmentId: dto.departmentId });
      const { steps, ...rest } = dto;
      const data = { ...rest, every: dto.use === 'REPEATING' ? dto.every : null, nextOn: dto.use === 'REPEATING' ? toDay(dto.nextOn!) : null };
      const create = steps.map((s, order) => ({ order, text: s.text }));
      if (id) {
        if (!(await tx.checklist.count({ where: { id, organisationId, status: 'ACTIVE' } }))) throw notFound('checklist');
        await tx.checklistStep.deleteMany({ where: { checklistId: id } });
        await tx.checklist.update({ where: { id }, data: { ...data, steps: { create } } });
      } else await tx.checklist.create({ data: { ...data, organisationId, steps: { create } } });
      await this.audit.record(tx, { action: id ? 'checklist.updated' : 'checklist.created', targetType: 'checklist', targetId: id ?? undefined, targetLabel: dto.name, summary: `${id ? 'Edited' : 'Added'} the checklist ${dto.name}` });
    });
  }

  async removeChecklist(id: string) {
    const { count } = await this.prisma.checklist.updateMany({ where: { id, organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' }, data: { status: 'ARCHIVED' } });
    if (!count) throw notFound('checklist');
    await this.audit.record(this.prisma, { action: 'checklist.removed', targetType: 'checklist', targetId: id, summary: 'Removed a checklist' });
  }

  private async fromChecklists(tx: Db, use: 'JOINING' | 'LEAVING', employeeId: string) {
    const e = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, include: { organisation: { select: { timezone: true } } } });
    const lists = await tx.checklist.findMany({ where: { organisationId: e.organisationId, use, status: 'ACTIVE' }, include: { steps: { orderBy: { order: 'asc' } } } });
    const from = [localDay(new Date(), e.organisation.timezone), use === 'JOINING' ? isoDay(e.startDate)! : ''].sort().at(-1)!;
    for (const c of lists) await this.auto(tx, { organisationId: e.organisationId, title: `${c.name}: ${nameOf(e)}`, departmentId: c.departmentId, branchId: e.branchId, aboutId: e.id, dueOn: toDay(addDays(from, c.daysToFinish)), steps: c.steps.map((s) => s.text) });
  }

  /** One task listing everything the leaver still holds. */
  private async collectAssets(tx: Db, employeeId: string) {
    const held = await tx.asset.findMany({ where: { employeeId, status: 'ASSIGNED' }, include: { employee: { include: { organisation: { select: { timezone: true } } } } } });
    if (!held.length) return;
    const e = held[0].employee!;
    await this.auto(tx, { organisationId: e.organisationId, title: `Collect company property from ${nameOf(e)}`, departmentId: e.departmentId, branchId: e.branchId, aboutId: e.id, priority: 'HIGH', dueOn: toDay(addDays(localDay(new Date(), e.organisation.timezone), 2)), steps: held.map((a) => `${a.tag}, ${a.name}`) });
  }

  private async auto(tx: Db, t: { organisationId: string; title: string; departmentId: string; branchId?: string | null; aboutId?: string; priority?: TaskPriority; dueOn: Date; steps: string[] }) {
    const { steps, ...data } = t;
    const row = await tx.task.create({ data: { ...data, number: await nextNumber(tx, t.organisationId, 'TSK'), createdBy: System.name, checks: { create: steps.map((text, order) => ({ order, text })) } } });
    await this.tell(tx, row, null);
  }

  async repeat(now = new Date()) {
    const due = await this.prisma.checklist.findMany({ where: { use: 'REPEATING', status: 'ACTIVE', nextOn: { lte: now } }, include: { steps: { orderBy: { order: 'asc' } }, organisation: { select: { timezone: true } } }, take: 200 });
    for (const c of due) {
      const today = localDay(now, c.organisation.timezone);
      const on = isoDay(c.nextOn)!;
      if (on > today) continue;
      // After a long stop, one task is enough. The missed ones can't be done any more.
      let next = on;
      while (next <= today) next = nextDate(next, c.every!, Number(on.slice(8)));
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.checklist.updateMany({ where: { id: c.id, nextOn: c.nextOn, status: 'ACTIVE' }, data: { nextOn: toDay(next) } });
        if (count) await this.auto(tx, { organisationId: c.organisationId, title: c.name, departmentId: c.departmentId, dueOn: toDay(addDays(today, c.daysToFinish)), steps: c.steps.map((s) => s.text) });
      }).catch((e: Error) => this.log.warn(e.message));
    }
  }

  /** Tells the department's head once when something is late. */
  async escalate(now = new Date()) {
    const late = await this.prisma.task.findMany({ where: { status: { in: ['TO_DO', 'DOING'] }, escalatedAt: null, dueOn: { lt: now } }, include: { department: true, organisation: { select: { timezone: true } } }, take: 500 });
    for (const t of late) {
      if (isoDay(t.dueOn)! >= localDay(now, t.organisation.timezone)) continue;
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.task.updateMany({ where: { id: t.id, escalatedAt: null }, data: { escalatedAt: now } });
        if (!count) return;
        const people = [...new Set([t.assigneeId, t.department.headUserId, t.createdById])].filter((v): v is string => !!v);
        await this.notifications.notify(tx, people, { category: 'tasks', title: `${t.number} is late`, body: t.title, link: `/tasks/${t.id}`, dedupeKey: `${t.id}:late:${isoDay(t.dueOn)}` });
      });
    }
  }
}

@ApiTags('Tasks')
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @RequirePermissions('tasks.view')
  list(@Query() q: TaskQueryDto) {
    return this.tasks.list(q);
  }
  @Get(':id')
  @RequirePermissions('tasks.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.tasks.get(id);
  }
  @Post()
  @RequirePermissions('tasks.create')
  create(@Body() dto: CreateTaskDto) {
    return this.tasks.create(dto);
  }
  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions('tasks.view')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTaskDto) {
    return this.tasks.update(id, dto);
  }
  @Post(':id/status')
  @HttpCode(204)
  @RequirePermissions('tasks.view')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TaskStatusDto) {
    return this.tasks.setStatus(id, dto);
  }
  @Post(':id/comments')
  @HttpCode(204)
  @RequirePermissions('tasks.view')
  comment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto) {
    return this.tasks.comment(id, dto.text);
  }
  @Post(':id/steps/:stepId')
  @HttpCode(204)
  @RequirePermissions('tasks.view')
  tick(@Param('id', ParseUUIDPipe) id: string, @Param('stepId', ParseUUIDPipe) stepId: string, @Body() dto: TickDto) {
    return this.tasks.tick(id, stepId, dto.done);
  }
}

@ApiTags('Checklists')
@Controller('checklists')
@RequirePermissions('tasks.manage')
export class ChecklistsController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  list() {
    return this.tasks.checklists();
  }
  @Post()
  @HttpCode(204)
  create(@Body() dto: ChecklistDto) {
    this.whole();
    return this.tasks.saveChecklist(null, dto);
  }
  @Patch(':id')
  @HttpCode(204)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChecklistDto) {
    this.whole();
    return this.tasks.saveChecklist(id, dto);
  }
  @Post(':id/remove')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    this.whole();
    return this.tasks.removeChecklist(id);
  }
  /** Checklists make work for every department, so a department's own manager can read them but not change them. */
  private whole() {
    if (RequestContext.actor().permissions.get('tasks.manage') !== 'ALL') throw forbidden();
  }
}

@Module({ controllers: [TasksController, ChecklistsController], providers: [TasksService] })
export class OperationsModule {}
