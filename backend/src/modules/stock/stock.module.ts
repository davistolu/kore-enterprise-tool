import { Body, Controller, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { invalid, notFound } from '../../common/errors';
import { contains, ListQueryDto, paginate } from '../../common/pagination';
import { recordsController } from '../../common/records';
import { Choice, Code, Decimal, Flag, Id, Money, Text } from '../../common/validation/fields';
import { addUp, money2, nameOf, num, numOrNull } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { type Prisma, type StockItem, StockMovementKind } from '../../generated/prisma/client';
import { AuditService } from '../audit-logs/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';

export class StockItemDto {
  @Text({ max: 120 }) name: string;
  @Code() code: string;
  @Text({ optional: true, max: 60 }) category?: string | null;
  @Text({ max: 20 }) unit: string;
  @Decimal({ min: 0, max: 99_999_999 }) lowAt: number;
}
export class StoreDto {
  @Text({ max: 80 }) name: string;
  @Code() code: string;
  @Id() branchId: string;
}
export class StockQueryDto extends ListQueryDto {
  @Id({ optional: true }) storeId?: string | null;
  @Text({ optional: true, max: 60 }) category?: string | null;
  @Flag({ optional: true, description: 'Only what is running low.' }) low?: boolean;
}
export class MovementQueryDto extends ListQueryDto {
  @Id({ optional: true }) itemId?: string | null;
  @Id({ optional: true }) storeId?: string | null;
  @Choice(StockMovementKind, { optional: true }) kind?: StockMovementKind | null;
}
const MOVES = { RECEIVED: 'RECEIVED', ISSUED: 'ISSUED', RETURNED: 'RETURNED', MOVED: 'MOVED', COUNTED: 'COUNTED' } as const;
export class MovementDto {
  @Choice(MOVES) kind: keyof typeof MOVES;
  @Id() itemId: string;
  @Id() storeId: string;
  @Id({ optional: true, description: 'Where it goes, when moving between stores.' }) toStoreId?: string | null;
  @Decimal({ min: 0, max: 99_999_999, description: 'For a count, how many there really are.' }) quantity: number;
  @Money({ optional: true, description: 'Price of one, when receiving.' }) unitCost?: number | null;
  @Id({ optional: true }) employeeId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Text({ optional: true, max: 300 }) note?: string | null;
}

/** Stock only ever changes through a movement, so the history always adds up to what is on the shelf. */
@Injectable()
export class StockService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notifications: NotificationsService) {}

  async list(q: StockQueryDto) {
    const { organisationId } = RequestContext.actor();
    const lowIds = q.low ? (await this.prisma.$queryRaw<{ id: string }[]>`SELECT i.id FROM stock_items i LEFT JOIN stock_levels l ON l.item_id = i.id WHERE i.organisation_id = ${organisationId}::uuid AND i.status = 'ACTIVE' GROUP BY i.id HAVING COALESCE(SUM(l.quantity), 0) <= i.low_at`).map((r) => r.id) : null;
    const where: Prisma.StockItemWhereInput = { organisationId, status: 'ACTIVE', category: q.category ?? undefined, ...(lowIds && { id: { in: lowIds } }), ...(q.storeId && { levels: { some: { storeId: q.storeId } } }), ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }, { category: contains(q.search) }] }) };
    const page = await paginate(q, (p) => this.prisma.stockItem.findMany({ where, include: { levels: { include: { store: { select: { id: true, name: true } } } } }, orderBy: [{ name: 'asc' }, { id: 'asc' }], ...p }), () => this.prisma.stockItem.count({ where }));
    return { ...page, data: page.data.map((i) => this.view(i)) };
  }

  private view(i: StockItem & { levels: { quantity: unknown; store: { id: string; name: string } }[] }) {
    const total = addUp(i.levels.map((l) => l.quantity));
    return { id: i.id, name: i.name, code: i.code, category: i.category, unit: i.unit, lowAt: num(i.lowAt), total, low: total <= num(i.lowAt), cost: num(i.cost), value: money2(total * num(i.cost)), stores: i.levels.map((l) => ({ ...l.store, quantity: num(l.quantity) })) };
  }

  async summary() {
    const { organisationId } = RequestContext.actor();
    const items = await this.prisma.stockItem.findMany({ where: { organisationId, status: 'ACTIVE' }, include: { levels: { include: { store: { select: { id: true, name: true } } } } } });
    const views = items.map((i) => this.view(i));
    return { items: views.length, low: views.filter((v) => v.low).length, value: addUp(views.map((v) => v.value)), categories: [...new Set(views.map((v) => v.category).filter((c): c is string => !!c))].sort() };
  }

  async get(id: string) {
    const i = await this.prisma.stockItem.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: { levels: { include: { store: { select: { id: true, name: true } } } } } });
    if (!i) throw notFound('item');
    return { ...this.view(i), status: i.status };
  }

  async movements(q: MovementQueryDto) {
    const where: Prisma.StockMovementWhereInput = { item: { organisationId: RequestContext.actor().organisationId, ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }) }, itemId: q.itemId ?? undefined, storeId: q.storeId ?? undefined, kind: q.kind ?? undefined };
    const page = await paginate(q, (p) => this.prisma.stockMovement.findMany({ where, include: { item: { select: { id: true, name: true, unit: true } }, store: { select: { id: true, name: true } }, employee: { select: { id: true, firstName: true, lastName: true } }, department: { select: { id: true, name: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.stockMovement.count({ where }));
    return { ...page, data: page.data.map((m) => ({ ...m, quantity: num(m.quantity), after: num(m.after), unitCost: numOrNull(m.unitCost), employee: m.employee && { id: m.employee.id, name: nameOf(m.employee) } })) };
  }

  async record(dto: MovementDto) {
    const actor = RequestContext.actor();
    const { organisationId } = actor;
    if (dto.kind !== 'COUNTED' && dto.quantity <= 0) throw invalid('Enter how many.', { quantity: 'Must be more than 0.' });
    if (dto.kind === 'COUNTED' && !dto.note) throw invalid('Say why the count is different.', { note: 'This is required for a count.' });
    if (dto.kind === 'MOVED' && (!dto.toStoreId || dto.toStoreId === dto.storeId)) throw invalid('Choose another store to move it to.', { toStoreId: 'Choose another store.' });
    if (dto.kind === 'ISSUED' && !dto.employeeId && !dto.departmentId) throw invalid('Choose who it is for.', { employeeId: 'Choose a person or a department.' });
    await this.prisma.$transaction(async (tx) => {
      // One lock on the item covers all its stores, so two people can't hand out the last one.
      await tx.$queryRaw`SELECT 1 FROM stock_items WHERE id = ${dto.itemId}::uuid FOR UPDATE`;
      const item = await tx.stockItem.findFirst({ where: { id: dto.itemId, organisationId, status: 'ACTIVE' }, include: { levels: true } });
      if (!item) throw chooseFromList('itemId', 'item');
      const stores = await tx.stockStore.findMany({ where: { id: { in: [dto.storeId, dto.toStoreId].filter((v): v is string => !!v) }, organisationId, status: 'ACTIVE' } });
      if (!stores.some((s) => s.id === dto.storeId)) throw chooseFromList('storeId', 'store');
      if (dto.kind === 'MOVED' && !stores.some((s) => s.id === dto.toStoreId)) throw chooseFromList('toStoreId', 'store');
      if (dto.employeeId && !(await tx.employee.count({ where: { id: dto.employeeId, organisationId, status: { not: 'LEFT' } } }))) throw chooseFromList('employeeId', 'person');
      if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('departmentId', 'department');

      const level = (storeId: string) => num(item.levels.find((l) => l.storeId === storeId)?.quantity);
      const before = addUp(item.levels.map((l) => l.quantity));
      const add = async (storeId: string, kind: StockMovementKind, quantity: number) => {
        const after = addUp([level(storeId), quantity]);
        if (after < 0) throw invalid(`There ${level(storeId) === 1 ? 'is' : 'are'} only ${level(storeId)} there.`, { quantity: 'More than is in this store.' });
        await tx.stockLevel.upsert({ where: { itemId_storeId: { itemId: item.id, storeId } }, create: { itemId: item.id, storeId, quantity: after }, update: { quantity: after } });
        await tx.stockMovement.create({ data: { itemId: item.id, storeId, kind, quantity, after, unitCost: kind === 'RECEIVED' ? dto.unitCost : null, employeeId: dto.employeeId, departmentId: dto.departmentId, note: dto.note, byName: actor.name } });
      };
      if (dto.kind === 'RECEIVED') {
        await add(dto.storeId, 'RECEIVED', dto.quantity);
        // The average price moves by how much came in at the new price.
        if (dto.unitCost !== null && dto.unitCost !== undefined) await tx.stockItem.update({ where: { id: item.id }, data: { cost: money2((before * num(item.cost) + dto.quantity * dto.unitCost) / (before + dto.quantity)) } });
      } else if (dto.kind === 'ISSUED') await add(dto.storeId, 'ISSUED', -dto.quantity);
      else if (dto.kind === 'RETURNED') await add(dto.storeId, 'RETURNED', dto.quantity);
      else if (dto.kind === 'MOVED') {
        await add(dto.storeId, 'MOVED_OUT', -dto.quantity);
        await add(dto.toStoreId!, 'MOVED_IN', dto.quantity);
      } else {
        const change = addUp([dto.quantity, -level(dto.storeId)]);
        if (!change) throw invalid('That is what we already have, so there is nothing to change.', { quantity: 'Same as now.' });
        await add(dto.storeId, 'COUNTED', change);
        await this.audit.record(tx, { action: 'stock.counted', targetType: 'stock_item', targetId: item.id, targetLabel: item.name, summary: `Corrected the count of ${item.name}`, changes: this.audit.diff({ Quantity: level(dto.storeId) }, { Quantity: dto.quantity, Reason: dto.note }) });
      }
      const after = addUp((await tx.stockLevel.findMany({ where: { itemId: item.id } })).map((l) => l.quantity));
      // Only when it crosses the line, so people aren't told again with every item handed out.
      if (after <= num(item.lowAt) && before > num(item.lowAt)) await this.tellLow(tx, item, after);
    });
  }

  private async tellLow(tx: Db, item: StockItem, left: number) {
    const people = await tx.user.findMany({ where: { organisationId: item.organisationId, status: 'ACTIVE', roles: { some: { role: { permissions: { some: { permissionKey: 'stock.move' } } } } } }, select: { id: true } });
    await this.notifications.notify(tx, people.map((p) => p.id), { category: 'stock', title: `${item.name} is running low`, body: `${left} ${item.unit}${left === 1 ? '' : 's'} left.`, link: `/stock/${item.id}`, dedupeKey: `${item.id}:low:${Date.now()}` });
  }
}

@ApiTags('Stock')
@Controller('stock')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get()
  @RequirePermissions('stock.view')
  list(@Query() q: StockQueryDto) {
    return this.stock.list(q);
  }
  @Get('summary')
  @RequirePermissions('stock.view')
  summary() {
    return this.stock.summary();
  }
  @Get('movements')
  @RequirePermissions('stock.view')
  movements(@Query() q: MovementQueryDto) {
    return this.stock.movements(q);
  }
  @Get(':id')
  @RequirePermissions('stock.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.stock.get(id);
  }
  @Post('movements')
  @HttpCode(204)
  @RequirePermissions('stock.move')
  record(@Body() dto: MovementDto) {
    return this.stock.record(dto);
  }
}

const onShelf = async (tx: Db, where: Prisma.StockLevelWhereInput) => Math.ceil(num((await tx.stockLevel.aggregate({ where, _sum: { quantity: true } }))._sum.quantity));
const Items = recordsController({
  path: 'stock-items', table: 'stockItem', noun: 'item', view: 'stock.view', manage: 'stock.manage', Create: StockItemDto, search: ['name', 'code', 'category'], sort: ['name', 'code'],
  describe: (i: StockItem) => ({ Name: i.name, Code: i.code, Category: i.category, 'Counted in': i.unit, 'Low at': num(i.lowAt) }), show: (i: StockItem) => ({ ...i, lowAt: num(i.lowAt), cost: num(i.cost) }), inUse: async (tx, id) => ({ 'left in stock': await onShelf(tx, { itemId: id }) }),
});
type StoreRow = Prisma.StockStoreGetPayload<{ include: { branch: true } }>;
const Stores = recordsController({
  path: 'stock-stores', table: 'stockStore', noun: 'store', view: 'stock.view', manage: 'stock.manage', Create: StoreDto, search: ['name', 'code'], sort: ['name', 'code'], include: { branch: { select: { id: true, name: true } } },
  describe: (s: StoreRow) => ({ Name: s.name, Code: s.code, Branch: s.branch.name }),
  prepare: async (tx, dto: StoreDto, organisationId) => {
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('branchId', 'branch');
    return { ...dto };
  },
  inUse: async (tx, id) => ({ 'items in stock': await onShelf(tx, { storeId: id }) }),
});

@Module({ controllers: [StockController, Items, Stores], providers: [StockService] })
export class StockModule {}
