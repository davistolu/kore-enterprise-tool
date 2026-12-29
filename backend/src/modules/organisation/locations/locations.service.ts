import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../../common/context/request-context';
import { conflict, notFound } from '../../../common/errors';
import { contains, orderBy, paginate } from '../../../common/pagination';
import { toCsv } from '../../../common/utils/csv';
import { type Db, PrismaService } from '../../../database/prisma.service';
import type { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../audit-logs/audit.service';
import { assertNoLoop, assertNothingInside, chooseFromList, codeTaken } from '../structure';
import type { CreateLocationDto, LocationQueryDto, UpdateLocationDto } from './locations.dto';

const INCLUDE = { branch: { select: { id: true, name: true } }, parent: { select: { id: true, name: true } } } satisfies Prisma.LocationInclude;
type Row = Prisma.LocationGetPayload<{ include: typeof INCLUDE }>;

/** What the audit log shows, in the words people see on screen. */
const describe = (r: Row) => ({ Name: r.name, Code: r.code, Branch: r.branch.name, Inside: r.parent?.name, Type: r.kind, Restricted: r.isRestricted, Description: r.description });

@Injectable()
export class LocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(q: LocationQueryDto) {
    const where = this.where(q);
    const order = orderBy<Prisma.LocationOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }), createdAt: (d) => ({ createdAt: d }), kind: (d) => ({ kind: d }), branch: (d) => ({ branch: { name: d } }), }, 'name:asc');
    return paginate(q, (p) => this.prisma.location.findMany({ where, include: INCLUDE, orderBy: order, ...p }), () => this.prisma.location.count({ where }));
  }

  async get(id: string, db: Db = this.prisma): Promise<Row> {
    const row = await db.location.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: INCLUDE });
    if (!row) throw notFound('location');
    return row;
  }

  async export(q: LocationQueryDto) {
    const rows = await this.prisma.location.findMany({ where: this.where(q), include: INCLUDE, orderBy: { name: 'asc' }, take: 10_000 });
    await this.audit.record(this.prisma, { action: 'location.exported', targetType: 'location', summary: `Downloaded a list of ${rows.length} locations` });
    return toCsv(rows, [{ header: 'Name', value: (r) => r.name }, { header: 'Code', value: (r) => r.code }, { header: 'Branch', value: (r) => r.branch.name }, { header: 'Inside', value: (r) => r.parent?.name }, { header: 'Type', value: (r) => r.kind }, { header: 'Restricted', value: (r) => (r.isRestricted ? 'Yes' : 'No') }, { header: 'Status', value: (r) => r.status }]);
  }

  create(dto: CreateLocationDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, dto);
      const row = await tx.location.create({ data: { ...dto, organisationId }, include: INCLUDE });
      await this.audit.record(tx, { action: 'location.created', targetType: 'location', targetId: row.id, targetLabel: row.name, summary: `Added the location ${row.name}`, changes: this.audit.diff({}, describe(row)) });
      return row;
    });
  }

  update(id: string, dto: UpdateLocationDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, tx);
      if (before.status === 'ARCHIVED') throw conflict('Restore this location before editing it.');
      await this.check(tx, dto, id);
      const after = await tx.location.update({ where: { id }, data: dto, include: INCLUDE });
      const changes = this.audit.diff(describe(before), describe(after));
      if (changes.length) await this.audit.record(tx, { action: 'location.updated', targetType: 'location', targetId: id, targetLabel: after.name, summary: `Edited the location ${after.name}`, changes });
      return after;
    });
  }

  archive(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ARCHIVED') return;
      assertNothingInside('location', { location: await tx.location.count({ where: { parentId: id, status: 'ACTIVE' } }) });
      await tx.location.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.record(tx, { action: 'location.archived', targetType: 'location', targetId: id, targetLabel: row.name, summary: `Archived the location ${row.name}` });
    });
  }

  restore(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ACTIVE') return;
      const parentsActive = !!(await tx.branch.count({ where: { id: row.branch.id, status: 'ACTIVE' } })) && (!row.parent || !!(await tx.location.count({ where: { id: row.parent.id, status: 'ACTIVE' } })));
      if (!parentsActive) throw conflict('Restore the record this location belongs to first.');
      await tx.location.update({ where: { id }, data: { status: 'ACTIVE' } });
      await this.audit.record(tx, { action: 'location.restored', targetType: 'location', targetId: id, targetLabel: row.name, summary: `Restored the location ${row.name}` });
    });
  }

  private where(q: LocationQueryDto): Prisma.LocationWhereInput {
    return {
      organisationId: RequestContext.actor().organisationId,
      status: q.status ?? undefined,
      branchId: q.branchId ?? undefined, kind: q.kind ?? undefined,
      ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }),
    };
  }

  private async check(tx: Db, dto: UpdateLocationDto, id?: string) {
    const { organisationId } = RequestContext.actor();
    if (dto.code && (await tx.location.count({ where: { organisationId, code: dto.code, id: { not: id } } }))) throw codeTaken();
    const branchId = dto.branchId ?? (id ? (await tx.location.findUniqueOrThrow({ where: { id } })).branchId : undefined);
    if (!branchId || !(await tx.branch.count({ where: { id: branchId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('branchId', 'branch');
    if (dto.parentId) {
      if (!(await tx.location.count({ where: { id: dto.parentId, branchId, status: 'ACTIVE' } }))) throw chooseFromList('parentId', 'location in the same branch');
      if (id) await assertNoLoop(id, dto.parentId, async (p) => (await tx.location.findUnique({ where: { id: p }, select: { parentId: true } }))?.parentId);
    }
    if (id && dto.branchId) {
      const now = await tx.location.findUniqueOrThrow({ where: { id }, select: { branchId: true, parentId: true } });
      if (now.branchId !== dto.branchId) {
        if (await tx.location.count({ where: { parentId: id } })) throw conflict('Move the places inside this one before changing its branch.');
        if (dto.parentId === undefined && now.parentId) throw chooseFromList('parentId', 'location in the same branch');
      }
    }
  }
}
