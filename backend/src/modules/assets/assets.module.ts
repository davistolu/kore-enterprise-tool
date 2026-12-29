import { Body, Controller, Get, Header, HttpCode, Injectable, Module, type OnApplicationBootstrap, type OnModuleInit, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags, PartialType } from '@nestjs/swagger';
import { localDay } from '@kore/contracts';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, ListQueryDto, orderBy, paginate } from '../../common/pagination';
import { recordsController } from '../../common/records';
import { toCsv } from '../../common/utils/csv';
import { Choice, Code, Day, Id, Money, Text, Whole } from '../../common/validation/fields';
import { dayOrNull, isoDay, nameOf, nextNumber, num, numOrNull, toDay } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { AssetCondition, type AssetEventKind, AssetStatus, type Prisma, VehicleLogKind } from '../../generated/prisma/client';
import { JobRunner } from '../../infrastructure/jobs/job-runner';
import { AuditService } from '../audit-logs/audit.service';
import { Attachments } from '../files/files.module';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';

export class AssetCategoryDto {
  @Text({ max: 60 }) name: string;
  @Code() code: string;
}
export class AssetQueryDto extends ListQueryDto {
  @Choice(AssetStatus, { optional: true }) status?: AssetStatus | null;
  @Id({ optional: true }) categoryId?: string | null;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) employeeId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
}
export class CreateAssetDto {
  @Text({ max: 120 }) name: string;
  @Id() categoryId: string;
  @Text({ optional: true, max: 80 }) serial?: string | null;
  @Id({ optional: true }) vendorId?: string | null;
  @Day({ optional: true }) boughtOn?: string | null;
  @Money({ optional: true }) value?: number | null;
  @Day({ optional: true }) warrantyUntil?: string | null;
  @Choice(AssetCondition) condition: AssetCondition;
  @Id() branchId: string;
  @Id({ optional: true }) locationId?: string | null;
  @Text({ optional: true, max: 500 }) note?: string | null;
}
export class UpdateAssetDto extends PartialType(CreateAssetDto) {}
export class GiveDto {
  @Id({ optional: true }) employeeId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Text({ optional: true, max: 300 }) note?: string | null;
}
export class ReturnDto {
  @Choice(AssetCondition) condition: AssetCondition;
  @Text({ optional: true, max: 300 }) note?: string | null;
}
export class MoveAssetDto {
  @Id() branchId: string;
  @Id({ optional: true }) locationId?: string | null;
  @Text({ optional: true, max: 300 }) note?: string | null;
}
export class AssetReportDto {
  @Choice({ DAMAGED: 'DAMAGED', LOST: 'LOST' }) kind: 'DAMAGED' | 'LOST';
  @Text({ min: 3, max: 500 }) note: string;
}
export class AssetStepDto {
  @Choice({ REPAIR_STARTED: 'REPAIR_STARTED', REPAIR_DONE: 'REPAIR_DONE', FOUND: 'FOUND', DISPOSED: 'DISPOSED' }) kind: 'REPAIR_STARTED' | 'REPAIR_DONE' | 'FOUND' | 'DISPOSED';
  @Text({ min: 3, max: 500 }) note: string;
  @Money({ optional: true, description: 'What a repair cost, or what a sale brought in.' }) cost?: number | null;
}
export class VehicleDto {
  @Text({ max: 80 }) name: string;
  @Text({ max: 20 }) plate: string;
  @Text({ optional: true, max: 40 }) kind?: string | null;
  @Id({ optional: true }) driverId?: string | null;
  @Id({ optional: true }) assetId?: string | null;
  @Whole({ max: 5_000_000 }) odometer: number;
  @Day({ optional: true }) licenceUntil?: string | null;
  @Day({ optional: true }) insuranceUntil?: string | null;
  @Day({ optional: true }) roadworthyUntil?: string | null;
}
export class VehicleLogDto {
  @Choice(VehicleLogKind) kind: VehicleLogKind;
  @Day() on: string;
  @Text({ min: 2, max: 500 }) text: string;
  @Whole({ optional: true, max: 5_000_000 }) odometer?: number | null;
  @Money({ optional: true }) cost?: number | null;
}

const REF = { select: { id: true, name: true } } as const;
const VIEW = { category: REF, vendor: REF, branch: REF, location: REF, department: REF, employee: { select: { id: true, firstName: true, lastName: true, userId: true } } } satisfies Prisma.AssetInclude;
type Row = Prisma.AssetGetPayload<{ include: typeof VIEW }>;
const NOBODY = '00000000-0000-0000-0000-000000000000';
const WORDS: Record<AssetStatus, string> = { AVAILABLE: 'Available', ASSIGNED: 'In use', IN_REPAIR: 'In repair', LOST: 'Lost', DISPOSED: 'Disposed of' };

@Injectable()
export class AssetsService implements OnModuleInit, OnApplicationBootstrap {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notifications: NotificationsService, private readonly attachments: Attachments, private readonly jobs: JobRunner) {}

  onModuleInit() {
    this.attachments.register('asset', async (actor, id) => {
      const a = actor.permissions.has('assets.view') && (await this.find(id).catch(() => null));
      return a ? { change: actor.permissions.has('assets.manage'), label: `${a.tag} ${a.name}` } : null;
    });
  }
  onApplicationBootstrap() {
    this.jobs.every('vehicle-papers', 6 * 3_600_000, () => this.remindPapers());
  }

  /** People see what they hold. Managers also see what their department and its people hold. */
  static seen(actor: Actor): Prisma.AssetWhereInput {
    const org = { organisationId: actor.organisationId };
    const own = { employee: { userId: actor.userId } };
    switch (actor.permissions.get('assets.view')) {
      case 'ALL': return org;
      case 'BRANCH': return { ...org, OR: [own, { branchId: actor.branchId ?? NOBODY }] };
      case 'DEPARTMENT': return { ...org, OR: [own, { departmentId: actor.departmentId ?? NOBODY }, { employee: { departmentId: actor.departmentId ?? NOBODY } }] };
      default: return { ...org, ...own };
    }
  }

  private where = (q: AssetQueryDto): Prisma.AssetWhereInput => ({
    AND: [
      AssetsService.seen(RequestContext.actor()), { status: q.status ?? undefined, categoryId: q.categoryId ?? undefined, branchId: q.branchId ?? undefined, employeeId: q.employeeId ?? undefined, departmentId: q.departmentId ?? undefined },
      q.search ? { OR: [{ tag: contains(q.search) }, { name: contains(q.search) }, { serial: contains(q.search) }, { employee: { firstName: contains(q.search) } }, { employee: { lastName: contains(q.search) } }] } : {},
    ],
  });

  async list(q: AssetQueryDto) {
    const where = this.where(q);
    const page = await paginate(q, (p) => this.prisma.asset.findMany({ where, include: VIEW, orderBy: orderBy<Prisma.AssetOrderByWithRelationInput>(q.sort, { tag: (d) => ({ tag: d }), name: (d) => ({ name: d }), boughtOn: (d) => ({ boughtOn: d }) }, 'tag:desc'), ...p }), () => this.prisma.asset.count({ where }));
    return { ...page, data: page.data.map(this.view) };
  }

  async export(q: AssetQueryDto) {
    const rows = await this.prisma.asset.findMany({ where: this.where(q), include: VIEW, orderBy: { tag: 'asc' }, take: 20_000 });
    await this.audit.record(this.prisma, { action: 'asset.exported', targetType: 'asset', summary: `Downloaded a list of ${rows.length} assets` });
    return toCsv(rows, [
      { header: 'Number', value: (a) => a.tag }, { header: 'Name', value: (a) => a.name }, { header: 'Category', value: (a) => a.category.name }, { header: 'Serial number', value: (a) => a.serial }, { header: 'Status', value: (a) => WORDS[a.status] }, { header: 'Condition', value: (a) => a.condition.toLowerCase() },
      { header: 'With', value: (a) => (a.employee ? nameOf(a.employee) : a.department?.name) }, { header: 'Branch', value: (a) => a.branch.name }, { header: 'Place', value: (a) => a.location?.name }, { header: 'Bought on', value: (a) => isoDay(a.boughtOn) }, { header: 'Value', value: (a) => numOrNull(a.value) }, { header: 'Warranty until', value: (a) => isoDay(a.warrantyUntil) },
    ]);
  }

  /** What something cost is only for people who look after assets. */
  private view = (a: Row) => {
    const money = RequestContext.actor().permissions.get('assets.view') === 'ALL';
    return {
      id: a.id, tag: a.tag, name: a.name, category: a.category, serial: a.serial, boughtOn: isoDay(a.boughtOn), warrantyUntil: isoDay(a.warrantyUntil), condition: a.condition, status: a.status, branch: a.branch, location: a.location, department: a.department, note: a.note, employee: a.employee && { id: a.employee.id, name: nameOf(a.employee) },
      ...(money && { value: numOrNull(a.value), vendor: a.vendor }),
    };
  };

  private async find(id: string, db: Db = this.prisma): Promise<Row> {
    const a = await db.asset.findFirst({ where: { AND: [{ id }, AssetsService.seen(RequestContext.actor())] }, include: VIEW });
    if (!a) throw notFound('asset');
    return a;
  }

  async get(id: string) {
    const actor = RequestContext.actor();
    const a = await this.find(id);
    const manage = actor.permissions.has('assets.manage');
    const events = await this.prisma.assetEvent.findMany({ where: { assetId: id }, orderBy: { createdAt: 'desc' }, take: 200 });
    return { ...this.view(a), events: events.map((e) => ({ ...e, cost: manage ? numOrNull(e.cost) : null })), canManage: manage, canReport: a.status === 'ASSIGNED' || a.status === 'AVAILABLE' ? manage || a.employee?.userId === actor.userId : false };
  }

  private async check(tx: Db, dto: UpdateAssetDto) {
    const { organisationId } = RequestContext.actor();
    const active = { organisationId, status: 'ACTIVE' as const };
    if (dto.categoryId && !(await tx.assetCategory.count({ where: { id: dto.categoryId, ...active } }))) throw chooseFromList('categoryId', 'category');
    if (dto.vendorId && !(await tx.vendor.count({ where: { id: dto.vendorId, ...active } }))) throw chooseFromList('vendorId', 'supplier');
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, ...active } }))) throw chooseFromList('branchId', 'branch');
  }
  private async checkPlace(tx: Db, branchId: string, locationId?: string | null) {
    if (locationId && !(await tx.location.count({ where: { id: locationId, branchId, status: 'ACTIVE' } }))) throw invalid('That place isn’t at this branch.', { locationId: 'Choose a place at this branch.' });
  }

  create(dto: CreateAssetDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, dto);
      await this.checkPlace(tx, dto.branchId, dto.locationId);
      const a = await tx.asset.create({ data: { ...dto, boughtOn: dayOrNull(dto.boughtOn), warrantyUntil: dayOrNull(dto.warrantyUntil), organisationId: actor.organisationId, tag: await nextNumber(tx, actor.organisationId, 'AST') } });
      await this.happened(tx, a.id, 'ADDED', 'Added to the register');
      await this.audit.record(tx, { action: 'asset.added', targetType: 'asset', targetId: a.id, targetLabel: `${a.tag} ${a.name}`, summary: `Added the asset ${a.tag}, ${a.name}` });
      return { id: a.id, tag: a.tag };
    });
  }

  async update(id: string, dto: UpdateAssetDto) {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.find(id, tx);
      if (before.status === 'DISPOSED') throw conflict('This was disposed of, so its record is closed.');
      await this.check(tx, dto);
      await this.checkPlace(tx, dto.branchId ?? before.branchId, dto.locationId === undefined ? before.locationId : dto.locationId);
      const after = await tx.asset.update({ where: { id }, data: { ...dto, boughtOn: dayOrNull(dto.boughtOn), warrantyUntil: dayOrNull(dto.warrantyUntil) }, include: VIEW });
      const say = (a: Row) => ({ Name: a.name, Category: a.category.name, 'Serial number': a.serial, Supplier: a.vendor?.name, 'Bought on': isoDay(a.boughtOn), Value: numOrNull(a.value), 'Warranty until': isoDay(a.warrantyUntil), Condition: a.condition, Branch: a.branch.name, Place: a.location?.name, Note: a.note });
      const changes = this.audit.diff(say(before), say(after));
      if (changes.length) await this.audit.record(tx, { action: 'asset.updated', targetType: 'asset', targetId: id, targetLabel: `${after.tag} ${after.name}`, summary: `Edited the asset ${after.tag}`, changes });
    });
  }

  private happened = (tx: Db, assetId: string, kind: AssetEventKind, text: string, note?: string | null, cost?: number | null) => tx.assetEvent.create({ data: { assetId, kind, text, note, cost, byName: RequestContext.actor().name } });

  /** Every change of hands or state goes through here: the row is locked, the step is checked, then recorded in both histories. */
  private async step(id: string, from: AssetStatus[], work: (tx: Db, a: Row) => Promise<{ data: Prisma.AssetUncheckedUpdateInput; kind: AssetEventKind; text: string; note?: string | null; cost?: number | null; tell?: { userId: string | null; title: string } }>) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM assets WHERE id = ${id}::uuid FOR UPDATE`;
      const a = await this.find(id, tx);
      if (!from.includes(a.status)) throw conflict(`This is “${WORDS[a.status]}”, so that isn’t possible.`);
      const s = await work(tx, a);
      await tx.asset.update({ where: { id }, data: s.data });
      const e = await this.happened(tx, id, s.kind, s.text, s.note, s.cost);
      await this.audit.record(tx, { action: `asset.${s.kind.toLowerCase()}`, targetType: 'asset', targetId: id, targetLabel: `${a.tag} ${a.name}`, summary: `${a.tag} ${a.name}: ${s.text}`, changes: this.audit.diff({}, { Note: s.note }) });
      if (s.tell?.userId && s.tell.userId !== RequestContext.actor().userId) await this.notifications.notify(tx, [s.tell.userId], { category: 'assets', title: s.tell.title, body: `${a.tag}, ${a.name}`, link: `/assets/${id}`, dedupeKey: e.id });
    });
  }

  give(id: string, dto: GiveDto) {
    if (!!dto.employeeId === !!dto.departmentId) throw invalid('Choose one person or one department.', { employeeId: 'Choose one.' });
    return this.step(id, ['AVAILABLE', 'ASSIGNED'], async (tx, a) => {
      const { organisationId } = RequestContext.actor();
      const e = dto.employeeId ? await tx.employee.findFirst({ where: { id: dto.employeeId, organisationId, status: { not: 'LEFT' } } }) : null;
      const d = dto.departmentId ? await tx.department.findFirst({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } }) : null;
      if (!e && !d) throw chooseFromList(dto.employeeId ? 'employeeId' : 'departmentId', dto.employeeId ? 'person' : 'department');
      if (a.employeeId === (e?.id ?? null) && a.departmentId === (d?.id ?? null)) throw conflict('They already have it.');
      const from = a.employee ? nameOf(a.employee) : a.department?.name;
      const to = e ? nameOf(e) : d!.name;
      return { data: { status: 'ASSIGNED', employeeId: e?.id ?? null, departmentId: d?.id ?? null }, kind: 'GIVEN', text: from ? `Passed from ${from} to ${to}` : `Given to ${to}`, note: dto.note, tell: { userId: e?.userId ?? null, title: 'You were given something to look after' } };
    });
  }
  takeBack = (id: string, dto: ReturnDto) => this.step(id, ['ASSIGNED'], async (_tx, a) => ({ data: { status: 'AVAILABLE', employeeId: null, departmentId: null, condition: dto.condition }, kind: 'RETURNED', text: `Returned by ${a.employee ? nameOf(a.employee) : a.department?.name}`, note: dto.note, tell: { userId: a.employee?.userId ?? null, title: 'Return recorded' } }));
  move(id: string, dto: MoveAssetDto) {
    return this.step(id, ['AVAILABLE', 'ASSIGNED', 'IN_REPAIR'], async (tx) => {
      await this.check(tx, dto);
      await this.checkPlace(tx, dto.branchId, dto.locationId);
      const b = await tx.branch.findUniqueOrThrow({ where: { id: dto.branchId } });
      const l = dto.locationId ? await tx.location.findUnique({ where: { id: dto.locationId } }) : null;
      return { data: { branchId: b.id, locationId: l?.id ?? null }, kind: 'MOVED', text: `Moved to ${[l?.name, b.name].filter(Boolean).join(', ')}`, note: dto.note };
    });
  }
  /** The person holding it can report damage or loss themselves. */
  report(id: string, dto: AssetReportDto) {
    return this.step(id, ['AVAILABLE', 'ASSIGNED'], async (tx, a) => {
      const actor = RequestContext.actor();
      if (!actor.permissions.has('assets.manage') && a.employee?.userId !== actor.userId) throw forbidden('Only the person who has it can report this.');
      const keepers = await tx.user.findMany({ where: { organisationId: a.organisationId, status: 'ACTIVE', id: { not: actor.userId }, roles: { some: { role: { permissions: { some: { permissionKey: 'assets.manage' } } } } } }, select: { id: true } });
      await this.notifications.notify(tx, keepers.map((k) => k.id), { category: 'assets', title: `${a.name} was reported ${dto.kind === 'LOST' ? 'lost' : 'damaged'}`, body: `${a.tag}: ${dto.note}`.slice(0, 200), link: `/assets/${id}`, dedupeKey: `${id}:${dto.kind}:${Date.now()}` });
      return dto.kind === 'LOST' ? { data: { status: 'LOST' }, kind: 'LOST', text: 'Reported lost', note: dto.note } : { data: { condition: 'BROKEN' }, kind: 'DAMAGED', text: 'Reported damaged', note: dto.note };
    });
  }
  next(id: string, dto: AssetStepDto) {
    const from: Record<AssetStepDto['kind'], AssetStatus[]> = { REPAIR_STARTED: ['AVAILABLE', 'ASSIGNED'], REPAIR_DONE: ['IN_REPAIR'], FOUND: ['LOST'], DISPOSED: ['AVAILABLE', 'IN_REPAIR', 'LOST'] };
    return this.step(id, from[dto.kind], async (_tx, a) => {
      // After a repair or being found, it goes back to whoever had it.
      const back: AssetStatus = a.employeeId || a.departmentId ? 'ASSIGNED' : 'AVAILABLE';
      const to = { REPAIR_STARTED: { status: 'IN_REPAIR' }, REPAIR_DONE: { status: back, condition: 'GOOD' }, FOUND: { status: back }, DISPOSED: { status: 'DISPOSED', employeeId: null, departmentId: null } }[dto.kind] as Prisma.AssetUncheckedUpdateInput;
      return { data: to, kind: dto.kind, text: { REPAIR_STARTED: 'Sent for repair', REPAIR_DONE: 'Repair finished', FOUND: 'Found', DISPOSED: 'Disposed of' }[dto.kind], note: dto.note, cost: dto.cost };
    });
  }

  // ---- Vehicles

  async logs(vehicleId: string, q: ListQueryDto) {
    const where = { vehicleId, vehicle: { organisationId: RequestContext.actor().organisationId } };
    const page = await paginate(q, (p) => this.prisma.vehicleLog.findMany({ where, orderBy: [{ on: 'desc' }, { createdAt: 'desc' }], ...p }), () => this.prisma.vehicleLog.count({ where }));
    const spent = await this.prisma.vehicleLog.groupBy({ by: ['kind'], where: { ...where, on: { gte: new Date(Date.now() - 365 * 86_400_000) } }, _sum: { cost: true } });
    return { ...page, data: page.data.map((l) => ({ ...l, on: isoDay(l.on), cost: numOrNull(l.cost) })), year: spent.map((s) => ({ kind: s.kind, cost: num(s._sum.cost) })) };
  }

  async addLog(vehicleId: string, dto: VehicleLogDto) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM vehicles WHERE id = ${vehicleId}::uuid FOR UPDATE`;
      const v = await tx.vehicle.findFirst({ where: { id: vehicleId, organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' } });
      if (!v) throw notFound('vehicle');
      const latest = await tx.vehicleLog.findFirst({ where: { vehicleId, odometer: { not: null }, on: { lte: toDay(dto.on) } }, orderBy: [{ on: 'desc' }, { odometer: 'desc' }] });
      if (dto.odometer && latest && dto.odometer < latest.odometer!) throw invalid(`The distance was already ${latest.odometer!.toLocaleString('en-NG')} km.`, { odometer: 'Must be the same or more.' });
      await tx.vehicleLog.create({ data: { ...dto, on: toDay(dto.on), vehicleId, byName: RequestContext.actor().name } });
      if (dto.odometer && dto.odometer > v.odometer) await tx.vehicle.update({ where: { id: vehicleId }, data: { odometer: dto.odometer } });
    });
  }

  /** One reminder a week while any paper is out of date or runs out within 30 days. */
  async remindPapers(now = new Date()) {
    const limit = { lte: new Date(now.getTime() + 30 * 86_400_000) };
    const rows = await this.prisma.vehicle.findMany({ where: { status: 'ACTIVE', AND: [{ OR: [{ licenceUntil: limit }, { insuranceUntil: limit }, { roadworthyUntil: limit }] }, { OR: [{ remindedOn: null }, { remindedOn: { lt: new Date(now.getTime() - 7 * 86_400_000) } }] }] }, include: { organisation: { select: { timezone: true } } }, take: 500 });
    for (const v of rows) {
      const papers = [['licence', v.licenceUntil], ['insurance', v.insuranceUntil], ['roadworthiness certificate', v.roadworthyUntil]].filter(([, d]) => d && (d as Date) <= limit.lte).map(([n, d]) => `${n as string} (${isoDay(d as Date)})`);
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.vehicle.updateMany({ where: { id: v.id, remindedOn: v.remindedOn }, data: { remindedOn: now } });
        if (!count) return;
        const people = await tx.user.findMany({ where: { organisationId: v.organisationId, status: 'ACTIVE', roles: { some: { role: { permissions: { some: { permissionKey: 'vehicles.manage' } } } } } }, select: { id: true } });
        await this.notifications.notify(tx, people.map((p) => p.id), { category: 'vehicles', title: `${v.name} (${v.plate}) needs papers renewed`, body: papers.join(', '), link: `/vehicles/${v.id}`, dedupeKey: `${v.id}:${localDay(now, v.organisation.timezone)}` });
      });
    }
  }
}

@ApiTags('Assets')
@Controller('assets')
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}

  @Get()
  @RequirePermissions('assets.view')
  list(@Query() q: AssetQueryDto) {
    return this.assets.list(q);
  }
  @Get('export')
  @RequirePermissions('assets.manage')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="assets.csv"')
  export(@Query() q: AssetQueryDto) {
    return this.assets.export(q);
  }
  @Get(':id')
  @RequirePermissions('assets.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.assets.get(id);
  }
  @Post()
  @RequirePermissions('assets.manage')
  create(@Body() dto: CreateAssetDto) {
    return this.assets.create(dto);
  }
  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions('assets.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAssetDto) {
    return this.assets.update(id, dto);
  }
  @Post(':id/give')
  @HttpCode(204)
  @RequirePermissions('assets.manage')
  give(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GiveDto) {
    return this.assets.give(id, dto);
  }
  @Post(':id/return')
  @HttpCode(204)
  @RequirePermissions('assets.manage')
  takeBack(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReturnDto) {
    return this.assets.takeBack(id, dto);
  }
  @Post(':id/move')
  @HttpCode(204)
  @RequirePermissions('assets.manage')
  move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveAssetDto) {
    return this.assets.move(id, dto);
  }
  @Post(':id/report')
  @HttpCode(204)
  @RequirePermissions('assets.view')
  report(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssetReportDto) {
    return this.assets.report(id, dto);
  }
  @Post(':id/step')
  @HttpCode(204)
  @RequirePermissions('assets.manage')
  step(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssetStepDto) {
    return this.assets.next(id, dto);
  }
}

@ApiTags('Vehicles')
@Controller('vehicles')
export class VehicleLogsController {
  constructor(private readonly assets: AssetsService) {}

  @Get(':id/logs')
  @RequirePermissions('vehicles.view')
  logs(@Param('id', ParseUUIDPipe) id: string, @Query() q: ListQueryDto) {
    return this.assets.logs(id, q);
  }
  @Post(':id/logs')
  @HttpCode(204)
  @RequirePermissions('vehicles.manage')
  add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VehicleLogDto) {
    return this.assets.addLog(id, dto);
  }
}

const Categories = recordsController({
  path: 'asset-categories', table: 'assetCategory', noun: 'category', view: 'assets.view', manage: 'assets.manage', Create: AssetCategoryDto, search: ['name', 'code'], sort: ['name', 'code'], describe: (c: { name: string; code: string }) => ({ Name: c.name, Code: c.code }),
  inUse: async (tx, id) => ({ asset: await tx.asset.count({ where: { categoryId: id, status: { not: 'DISPOSED' } } }) }),
});
type VehicleRow = Prisma.VehicleGetPayload<{ include: { driver: { select: { id: true; firstName: true; lastName: true } }; asset: { select: { id: true; tag: true } } } }>;
const Vehicles = recordsController({
  path: 'vehicles', table: 'vehicle', noun: 'vehicle', view: 'vehicles.view', manage: 'vehicles.manage', Create: VehicleDto, search: ['name', 'plate', 'kind'], sort: ['name', 'plate', 'odometer'], include: { driver: { select: { id: true, firstName: true, lastName: true } }, asset: { select: { id: true, tag: true } } },
  describe: (v: VehicleRow) => ({ Name: v.name, 'Plate number': v.plate, Kind: v.kind, Driver: v.driver && nameOf(v.driver), Distance: v.odometer, 'Licence until': isoDay(v.licenceUntil), 'Insurance until': isoDay(v.insuranceUntil), 'Roadworthy until': isoDay(v.roadworthyUntil) }),
  show: (v: VehicleRow) => ({ ...v, driver: v.driver && { id: v.driver.id, name: nameOf(v.driver) }, licenceUntil: isoDay(v.licenceUntil), insuranceUntil: isoDay(v.insuranceUntil), roadworthyUntil: isoDay(v.roadworthyUntil) }),
  prepare: async (tx, dto: VehicleDto, organisationId) => {
    if (dto.driverId && !(await tx.employee.count({ where: { AND: [{ id: dto.driverId, status: { not: 'LEFT' } }, { organisationId }] } }))) throw chooseFromList('driverId', 'driver');
    if (dto.assetId && !(await tx.asset.count({ where: { id: dto.assetId, organisationId, status: { not: 'DISPOSED' } } }))) throw chooseFromList('assetId', 'asset');
    return { ...dto, ...(dto.plate && { plate: dto.plate.toUpperCase() }), licenceUntil: dayOrNull(dto.licenceUntil), insuranceUntil: dayOrNull(dto.insuranceUntil), roadworthyUntil: dayOrNull(dto.roadworthyUntil) };
  },
});

@Module({ controllers: [AssetsController, VehicleLogsController, Categories, Vehicles], providers: [AssetsService] })
export class AssetsModule {}
