import { Body, Controller, Get, Header, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, type Type } from '@nestjs/common';
import { ApiBody, ApiTags, PartialType } from '@nestjs/swagger';
import { type Db, PrismaService } from '../database/prisma.service';
import { AuditService, type Plain } from '../modules/audit-logs/audit.service';
import { assertNothingInside, codeTaken, StructureQueryDto } from '../modules/organisation/structure';
import type { PermissionKey } from '../modules/roles/permission-catalogue';
import { RequestContext } from './context/request-context';
import { AnyUser, RequirePermissions } from './decorators/access.decorators';
import { conflict, notFound } from './errors';
import { contains, orderBy, paginate } from './pagination';
import { toCsv } from './utils/csv';
import { appValidationPipe } from './validation/validation.pipe';

type Row = { id: string; status: 'ACTIVE' | 'ARCHIVED' } & Record<string, unknown>;
/** The few calls used here. Prisma's own types can't be written once for every table. */
interface Table {
  findMany(a: object): Promise<Row[]>;
  count(a: object): Promise<number>;
  findFirst(a: object): Promise<Row | null>;
  create(a: object): Promise<Row>;
  update(a: object): Promise<Row>;
}

export interface RecordOptions {
  path: string;
  /** Name of the table on the Prisma client. */
  table: string;
  noun: string;
  /** Who may read the list. Null means anyone signed in, for lists that only fill pickers. */
  view: PermissionKey | null;
  manage: PermissionKey;
  Create: Type<object>;
  search: string[];
  sort: string[];
  include?: object;
  nameField?: string;
  /** Labels for the audit log. */
  describe: (r: never) => Record<string, Plain>;
  /** Shapes a row for the API, for example turning decimals into numbers. */
  show?: (r: never) => object;
  /** Checks linked records and turns the request into column values. */
  prepare?: (tx: Db, dto: never, organisationId: string, id: string | null) => Promise<object>;
  /** What must be dealt with before archiving. */
  inUse?: (tx: Db, id: string) => Promise<Record<string, number>>;
  /** Extra filters from the address, checked by the module. */
  Query?: Type<StructureQueryDto>;
  filter?: (q: never) => object;
}

/** List, get, add, edit, archive, restore and download for simple named records. Everything is checked, scoped to the organisation and audited. */
export function recordsController(o: RecordOptions): Type<object> {
  const read = o.view ? RequirePermissions(o.view) : AnyUser();
  const nameField = o.nameField ?? 'name';
  const Update = PartialType(o.Create as Type<object>);
  Object.defineProperty(Update, 'name', { value: `Update${o.Create.name}` });
  const Query_ = o.Query ?? StructureQueryDto;
  const show = (r: Row) => (o.show ? o.show(r as never) : r);
  const describe = (r: Row) => o.describe(r as never);
  const type = o.table.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

  @ApiTags(o.noun.charAt(0).toUpperCase() + o.noun.slice(1))
  @Controller(o.path)
  class Records {
    constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(AuditService) private readonly audit: AuditService) {}

    private table(db: Db) {
      return (db as unknown as Record<string, Table>)[o.table];
    }
    private where(q: StructureQueryDto) {
      return { organisationId: RequestContext.actor().organisationId, status: q.status ?? undefined, ...(q.search && { OR: o.search.map((f) => ({ [f]: contains(q.search!) })) }), ...o.filter?.(q as never) };
    }

    @Get()
    @read
    async list(@Query(appValidationPipe(Query_)) q: StructureQueryDto) {
      const where = this.where(q);
      const order = orderBy(q.sort, Object.fromEntries(o.sort.map((f) => [f, (d: string) => ({ [f]: d })])), `${o.sort[0]}:asc`);
      const page = await paginate(q, (p) => this.table(this.prisma).findMany({ where, include: o.include, orderBy: order, ...p }), () => this.table(this.prisma).count({ where }));
      return { ...page, data: page.data.map(show) };
    }

    @Get('export')
    @RequirePermissions(o.manage)
    @Header('Content-Type', 'text/csv; charset=utf-8')
    @Header('Content-Disposition', `attachment; filename="${o.path}.csv"`)
    async export(@Query(appValidationPipe(Query_)) q: StructureQueryDto) {
      const rows = await this.table(this.prisma).findMany({ where: this.where(q), include: o.include, orderBy: { [nameField]: 'asc' }, take: 10_000 });
      await this.audit.record(this.prisma, { action: `${type}.exported`, targetType: type, summary: `Downloaded ${rows.length} records from ${o.path.replaceAll('-', ' ')}` });
      return toCsv(rows, Object.keys(rows[0] ? describe(rows[0]) : { Name: '' }).map((header) => ({ header, value: (r: Row) => { const v = describe(r)[header]; return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v; } })));
    }

    @Get(':id')
    @read
    async get(@Param('id', ParseUUIDPipe) id: string) {
      return show(await this.find(this.prisma, id));
    }

    @Post()
    @RequirePermissions(o.manage)
    @ApiBody({ type: o.Create })
    create(@Body(appValidationPipe(o.Create)) dto: object) {
      return this.save(async (tx, organisationId) => ({ before: null, row: await this.table(tx).create({ data: { ...(await this.values(tx, dto, organisationId, null)), organisationId }, include: o.include }), word: 'Added', action: 'created' }));
    }

    @Patch(':id')
    @RequirePermissions(o.manage)
    @ApiBody({ type: Update })
    update(@Param('id', ParseUUIDPipe) id: string, @Body(appValidationPipe(Update)) dto: object) {
      return this.save(async (tx, organisationId) => {
        const before = await this.find(tx, id);
        if (before.status === 'ARCHIVED') throw conflict(`Restore this ${o.noun} before editing it.`);
        return { before, row: await this.table(tx).update({ where: { id }, data: await this.values(tx, dto, organisationId, id), include: o.include }), word: 'Edited', action: 'updated' };
      });
    }

    @Post(':id/archive')
    @HttpCode(204)
    @RequirePermissions(o.manage)
    async archive(@Param('id', ParseUUIDPipe) id: string) {
      await this.setStatus(id, 'ARCHIVED');
    }

    @Post(':id/restore')
    @HttpCode(204)
    @RequirePermissions(o.manage)
    async restore(@Param('id', ParseUUIDPipe) id: string) {
      await this.setStatus(id, 'ACTIVE');
    }

    private setStatus(id: string, status: Row['status']) {
      return this.save(async (tx) => {
        const before = await this.find(tx, id);
        if (status === 'ARCHIVED' && o.inUse) assertNothingInside(o.noun, await o.inUse(tx, id));
        return { before, row: await this.table(tx).update({ where: { id }, data: { status }, include: o.include }), word: status === 'ARCHIVED' ? 'Archived' : 'Restored', action: status === 'ARCHIVED' ? 'archived' : 'restored' };
      });
    }

    private async find(db: Db, id: string) {
      const row = await this.table(db).findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: o.include });
      if (!row) throw notFound(o.noun);
      return row;
    }
    private async values(tx: Db, dto: object, organisationId: string, id: string | null) {
      return o.prepare ? o.prepare(tx, dto as never, organisationId, id) : { ...dto };
    }

    private async save(work: (tx: Db, organisationId: string) => Promise<{ before: Row | null; row: Row; word: string; action: string }>) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const { before, row, word, action } = await work(tx, RequestContext.actor().organisationId);
          const changes = this.audit.diff(before ? describe(before) : {}, describe(row));
          if (changes.length || before?.status !== row.status) {
            const label = String(row[nameField]);
            await this.audit.record(tx, { action: `${type}.${action}`, targetType: type, targetId: row.id, targetLabel: label, summary: `${word} the ${o.noun} ${label}`, changes });
          }
          return show(row);
        });
      } catch (e) {
        if ((e as { code?: string }).code === 'P2002') throw codeTaken();
        throw e;
      }
    }
  }
  Object.defineProperty(Records, 'name', { value: `${o.table.charAt(0).toUpperCase()}${o.table.slice(1)}Records` });
  return Records;
}
