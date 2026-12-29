import { Body, Controller, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags, PartialType } from '@nestjs/swagger';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { AnyUser, RequirePermissions } from '../../common/decorators/access.decorators';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, ListQueryDto, paginate } from '../../common/pagination';
import { recordsController } from '../../common/records';
import { Choice, Day, Flag, Id, Ids, Moment, Text } from '../../common/validation/fields';
import { dayOrNull, isoDay, nameOf, toDay } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { AnnouncementKind, type Article, CalendarKind, type Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit-logs/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList, StructureQueryDto } from '../organisation/structure';

export class NewsQueryDto extends ListQueryDto {
  @Choice(AnnouncementKind, { optional: true }) kind?: AnnouncementKind | null;
  @Flag({ optional: true, description: 'Everything ever posted, for people who manage news.' }) all?: boolean;
}
export class NewsDto {
  @Choice(AnnouncementKind) kind: AnnouncementKind;
  @Text({ max: 150 }) title: string;
  @Text({ max: 10_000 }) body: string;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Flag({ description: 'People must confirm they read it.' }) mustConfirm: boolean;
  @Day({ optional: true }) endsOn?: string | null;
}
export class UpdateNewsDto extends PartialType(NewsDto) {}
export class RangeDto {
  @Day() from: string;
  @Day() to: string;
}
export class EntryDto {
  @Choice(CalendarKind) kind: CalendarKind;
  @Text({ max: 150 }) title: string;
  @Text({ optional: true, max: 3000 }) detail?: string | null;
  @Text({ optional: true, max: 250 }) place?: string | null;
  @Moment() startsAt: string;
  @Moment() endsAt: string;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Ids({ optional: true, max: 200 }) guests?: string[];
}
export class ComingDto {
  @Flag() coming: boolean;
}
export class ArticleDto {
  @Text({ max: 150 }) title: string;
  @Text({ max: 60 }) topic: string;
  @Text({ max: 50_000 }) body: string;
}
export class ArticleQueryDto extends StructureQueryDto {
  @Text({ optional: true, max: 60 }) topic?: string | null;
}

/** Company-wide, or for one branch, one department, or a department at a branch. */
const forMe = (a: Actor) => ({ AND: [{ OR: [{ branchId: null }, ...(a.branchId ? [{ branchId: a.branchId }] : [])] }, { OR: [{ departmentId: null }, ...(a.departmentId ? [{ departmentId: a.departmentId }] : [])] }] });
const PLACE = { branch: { select: { id: true, name: true } }, department: { select: { id: true, name: true } } } as const;

@Injectable()
export class NewsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notifications: NotificationsService) {}

  private audience(tx: Db, organisationId: string, t: { branchId?: string | null; departmentId?: string | null }) {
    return tx.user.findMany({ where: { organisationId, status: 'ACTIVE', branchId: t.branchId ?? undefined, departmentId: t.departmentId ?? undefined }, select: { id: true } });
  }
  private async checkPlace(tx: Db, organisationId: string, t: { branchId?: string | null; departmentId?: string | null }) {
    if (t.branchId && !(await tx.branch.count({ where: { id: t.branchId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('branchId', 'branch');
    if (t.departmentId && !(await tx.department.count({ where: { id: t.departmentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('departmentId', 'department');
  }

  async list(q: NewsQueryDto) {
    const actor = RequestContext.actor();
    const manage = actor.permissions.has('news.manage');
    if (q.all && !manage) throw forbidden();
    const where: Prisma.AnnouncementWhereInput = { AND: [{ organisationId: actor.organisationId, kind: q.kind ?? undefined }, q.all ? {} : { status: 'ACTIVE', OR: [{ endsOn: null }, { endsOn: { gte: toDay(isoDay(new Date())!) } }], ...forMe(actor) }, q.search ? { OR: [{ title: contains(q.search) }, { body: contains(q.search) }] } : {}] };
    const page = await paginate(q, (p) => this.prisma.announcement.findMany({ where, include: { ...PLACE, reads: { where: { userId: actor.userId } }, _count: { select: { reads: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.announcement.count({ where }));
    return { ...page, data: page.data.map(({ reads, _count, ...a }) => ({ ...a, endsOn: isoDay(a.endsOn), readAt: reads[0]?.readAt ?? null, confirmedAt: reads[0]?.confirmedAt ?? null, ...(manage && { readCount: _count.reads }) })) };
  }

  /** Who has and hasn't confirmed, for the person who posted it. */
  async readers(id: string) {
    const { organisationId } = RequestContext.actor();
    const a = await this.prisma.announcement.findFirst({ where: { id, organisationId }, include: { reads: true } });
    if (!a) throw notFound('post');
    const people = await this.prisma.user.findMany({ where: { id: { in: (await this.audience(this.prisma, organisationId, a)).map((u) => u.id) } }, select: { id: true, firstName: true, lastName: true, department: { select: { name: true } } }, orderBy: { firstName: 'asc' } });
    return people.map((p) => { const r = a.reads.find((x) => x.userId === p.id); return { id: p.id, name: nameOf(p), department: p.department?.name ?? null, readAt: r?.readAt ?? null, confirmedAt: r?.confirmedAt ?? null }; });
  }

  post(dto: NewsDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.checkPlace(tx, actor.organisationId, dto);
      const a = await tx.announcement.create({ data: { ...dto, endsOn: dayOrNull(dto.endsOn), organisationId: actor.organisationId, byId: actor.userId, byName: actor.name } });
      const people = (await this.audience(tx, actor.organisationId, a)).map((u) => u.id).filter((u) => u !== actor.userId);
      await this.notifications.notify(tx, people, { category: 'news', title: a.title, body: a.mustConfirm ? 'Please read this and confirm.' : a.body.slice(0, 140), link: '/news', dedupeKey: `${a.id}:posted` });
      await this.audit.record(tx, { action: 'news.posted', targetType: 'announcement', targetId: a.id, targetLabel: a.title, summary: `Posted “${a.title}” to ${people.length} ${people.length === 1 ? 'person' : 'people'}` });
      return { id: a.id };
    });
  }

  async update(id: string, dto: UpdateNewsDto) {
    const { organisationId } = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const a = await tx.announcement.findFirst({ where: { id, organisationId, status: 'ACTIVE' } });
      if (!a) throw notFound('post');
      // People confirmed the words they saw, so those can't change underneath them.
      if (a.mustConfirm && (dto.body !== undefined && dto.body !== a.body) && (await tx.announcementRead.count({ where: { announcementId: id, confirmedAt: { not: null } } }))) throw conflict('People already confirmed this text. Post a new one instead.');
      await this.checkPlace(tx, organisationId, dto);
      const row = await tx.announcement.update({ where: { id }, data: { ...dto, endsOn: dayOrNull(dto.endsOn) } });
      await this.audit.record(tx, { action: 'news.edited', targetType: 'announcement', targetId: id, targetLabel: row.title, summary: `Edited “${row.title}”`, changes: this.audit.diff({ Title: a.title, Text: a.body.slice(0, 300) }, { Title: row.title, Text: row.body.slice(0, 300) }) });
    });
  }

  async remove(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const a = await tx.announcement.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' } });
      if (!a) throw notFound('post');
      await tx.announcement.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.record(tx, { action: 'news.taken_down', targetType: 'announcement', targetId: id, targetLabel: a.title, summary: `Took down “${a.title}”` });
    });
  }

  async read(id: string, confirm: boolean) {
    const actor = RequestContext.actor();
    const a = await this.prisma.announcement.findFirst({ where: { id, organisationId: actor.organisationId, status: 'ACTIVE', ...forMe(actor) } });
    if (!a) throw notFound('post');
    const confirmedAt = confirm ? new Date() : undefined;
    await this.prisma.announcementRead.upsert({ where: { announcementId_userId: { announcementId: id, userId: actor.userId } }, create: { announcementId: id, userId: actor.userId, confirmedAt }, update: { confirmedAt } });
  }

  // ---- Calendar

  async calendar(q: RangeDto) {
    const actor = RequestContext.actor();
    if (Date.parse(q.to) - Date.parse(q.from) > 100 * 86_400_000) throw invalid('Choose 3 months or less.', { to: 'Choose an earlier date.' });
    // A day on each side covers every time zone. The screen places each entry by local time.
    const range = { gte: new Date(Date.parse(q.from) - 86_400_000), lte: new Date(Date.parse(q.to) + 2 * 86_400_000) };
    const [entries, holidays] = await Promise.all([
      this.prisma.calendarEntry.findMany({ where: { organisationId: actor.organisationId, startsAt: { lte: range.lte }, endsAt: { gte: range.gte }, cancelledAt: null, OR: [{ kind: 'EVENT', ...forMe(actor) }, { byId: actor.userId }, { guests: { some: { userId: actor.userId } } }] }, include: { ...PLACE, guests: { include: { user: { select: { firstName: true, lastName: true } } } } }, orderBy: { startsAt: 'asc' }, take: 1000 }),
      this.prisma.publicHoliday.findMany({ where: { organisationId: actor.organisationId, day: { gte: toDay(q.from), lte: toDay(q.to) }, OR: [{ branchId: null }, ...(actor.branchId ? [{ branchId: actor.branchId }] : [])] }, orderBy: { day: 'asc' } }),
    ]);
    return {
      holidays: holidays.map((h) => ({ id: h.id, day: isoDay(h.day), name: h.name })),
      entries: entries.map(({ guests, ...e }) => ({ ...e, mine: e.byId === actor.userId, invited: guests.some((g) => g.userId === actor.userId), coming: guests.find((g) => g.userId === actor.userId)?.coming ?? null, guests: guests.map((g) => ({ id: g.userId, name: nameOf(g.user), coming: g.coming })) })),
    };
  }

  addEntry(dto: EntryDto) {
    const actor = RequestContext.actor();
    if (dto.kind === 'EVENT' && !actor.permissions.has('news.manage')) throw forbidden('Only people who manage news can add events. You can plan a meeting.');
    if (new Date(dto.endsAt) <= new Date(dto.startsAt)) throw invalid('The end is before the start.', { endsAt: 'Choose a later time.' });
    const guests = dto.kind === 'MEETING' ? [...new Set(dto.guests ?? [])].filter((g) => g !== actor.userId) : [];
    if (dto.kind === 'MEETING' && !guests.length) throw invalid('Invite at least one person.', { guests: 'Invite at least one person.' });
    return this.prisma.$transaction(async (tx) => {
      await this.checkPlace(tx, actor.organisationId, dto);
      if ((await tx.user.count({ where: { id: { in: guests }, organisationId: actor.organisationId, status: 'ACTIVE' } })) !== guests.length) throw chooseFromList('guests', 'person');
      const { guests: _, ...rest } = dto;
      const e = await tx.calendarEntry.create({ data: { ...rest, ...(dto.kind === 'MEETING' && { branchId: null, departmentId: null }), startsAt: new Date(dto.startsAt), endsAt: new Date(dto.endsAt), organisationId: actor.organisationId, byId: actor.userId, byName: actor.name, guests: { create: guests.map((userId) => ({ userId })) } } });
      const people = dto.kind === 'MEETING' ? guests : (await this.audience(tx, actor.organisationId, e)).map((u) => u.id).filter((u) => u !== actor.userId);
      await this.notifications.notify(tx, people, { category: 'calendar', title: dto.kind === 'MEETING' ? `${actor.name} invited you: ${e.title}` : e.title, body: e.place ?? undefined, link: `/calendar?day=${dto.startsAt.slice(0, 10)}`, dedupeKey: `${e.id}:added` });
      if (dto.kind === 'EVENT') await this.audit.record(tx, { action: 'event.added', targetType: 'event', targetId: e.id, targetLabel: e.title, summary: `Added the event ${e.title}` });
      return { id: e.id };
    });
  }

  async answer(id: string, coming: boolean) {
    const { userId } = RequestContext.actor();
    const { count } = await this.prisma.calendarGuest.updateMany({ where: { entryId: id, userId, entry: { cancelledAt: null } }, data: { coming } });
    if (!count) throw notFound('meeting');
  }

  async cancel(id: string) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const e = await tx.calendarEntry.findFirst({ where: { id, organisationId: actor.organisationId, cancelledAt: null }, include: { guests: true } });
      if (!e || (e.byId !== actor.userId && !(e.kind === 'EVENT' && actor.permissions.has('news.manage')))) throw notFound('entry');
      await tx.calendarEntry.update({ where: { id }, data: { cancelledAt: new Date() } });
      const people = e.kind === 'MEETING' ? e.guests.map((g) => g.userId) : (await this.audience(tx, actor.organisationId, e)).map((u) => u.id).filter((u) => u !== actor.userId);
      if (e.endsAt > new Date()) await this.notifications.notify(tx, people, { category: 'calendar', title: `${e.title} is cancelled`, link: '/calendar', dedupeKey: `${id}:cancelled` });
    });
  }
}

@ApiTags('News')
@Controller('news')
export class NewsController {
  constructor(private readonly news: NewsService) {}

  @Get()
  @AnyUser()
  list(@Query() q: NewsQueryDto) {
    return this.news.list(q);
  }
  @Post()
  @RequirePermissions('news.manage')
  post(@Body() dto: NewsDto) {
    return this.news.post(dto);
  }
  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions('news.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateNewsDto) {
    return this.news.update(id, dto);
  }
  @Post(':id/remove')
  @HttpCode(204)
  @RequirePermissions('news.manage')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.news.remove(id);
  }
  @Get(':id/readers')
  @RequirePermissions('news.manage')
  readers(@Param('id', ParseUUIDPipe) id: string) {
    return this.news.readers(id);
  }
  @Post(':id/read')
  @HttpCode(204)
  @AnyUser()
  read(@Param('id', ParseUUIDPipe) id: string) {
    return this.news.read(id, false);
  }
  @Post(':id/confirm')
  @HttpCode(204)
  @AnyUser()
  confirm(@Param('id', ParseUUIDPipe) id: string) {
    return this.news.read(id, true);
  }
}

@ApiTags('Calendar')
@Controller('calendar')
@AnyUser()
export class CalendarController {
  constructor(private readonly news: NewsService) {}

  @Get()
  list(@Query() q: RangeDto) {
    return this.news.calendar(q);
  }
  @Post()
  add(@Body() dto: EntryDto) {
    return this.news.addEntry(dto);
  }
  @Post(':id/answer')
  @HttpCode(204)
  answer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ComingDto) {
    return this.news.answer(id, dto.coming);
  }
  @Post(':id/cancel')
  @HttpCode(204)
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.news.cancel(id);
  }
}

const Articles = recordsController({
  path: 'guides', table: 'article', noun: 'guide', view: null, manage: 'news.manage', Create: ArticleDto, nameField: 'title', search: ['title', 'topic', 'body'], sort: ['title', 'topic', 'updatedAt'], Query: ArticleQueryDto, filter: (q: ArticleQueryDto) => ({ topic: q.topic ?? undefined }),
  describe: (a: Article) => ({ Title: a.title, Topic: a.topic, Text: a.body.slice(0, 500), 'Last changed by': a.byName }),
  prepare: async (_tx, dto: ArticleDto) => ({ ...dto, byName: RequestContext.actor().name }),
});

@Module({ controllers: [NewsController, CalendarController, Articles], providers: [NewsService] })
export class NewsModule {}
