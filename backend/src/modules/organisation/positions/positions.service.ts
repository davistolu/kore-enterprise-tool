import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../../common/context/request-context';
import { conflict, notFound } from '../../../common/errors';
import { contains, orderBy, paginate } from '../../../common/pagination';
import { toCsv } from '../../../common/utils/csv';
import { type Db, PrismaService } from '../../../database/prisma.service';
import type { Prisma } from '../../../generated/prisma/client';
import { EventBus } from '../../../infrastructure/events/event-bus';
import { AuditService } from '../../audit-logs/audit.service';
import { chooseFromList, codeTaken } from '../structure';
import type { CreatePositionDto, PositionQueryDto, UpdatePositionDto } from './positions.dto';

const INCLUDE = { department: { select: { id: true, name: true } } } satisfies Prisma.PositionInclude;
type Row = Prisma.PositionGetPayload<{ include: typeof INCLUDE }>;

/** What the audit log shows, in the words people see on screen. */
const describe = (r: Row) => ({ Title: r.title, Code: r.code, Department: r.department.name, Grade: r.grade, Description: r.description });

@Injectable()
export class PositionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  list(q: PositionQueryDto) {
    const where = this.where(q);
    const order = orderBy<Prisma.PositionOrderByWithRelationInput>(q.sort, { title: (d) => ({ title: d }), code: (d) => ({ code: d }), createdAt: (d) => ({ createdAt: d }), department: (d) => ({ department: { name: d } }), grade: (d) => ({ grade: { sort: d, nulls: 'last' } }), }, 'title:asc');
    return paginate(q, (p) => this.prisma.position.findMany({ where, include: INCLUDE, orderBy: order, ...p }), () => this.prisma.position.count({ where }));
  }

  async get(id: string, db: Db = this.prisma): Promise<Row> {
    const row = await db.position.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: INCLUDE });
    if (!row) throw notFound('position');
    return row;
  }

  async export(q: PositionQueryDto) {
    const rows = await this.prisma.position.findMany({ where: this.where(q), include: INCLUDE, orderBy: { title: 'asc' }, take: 10_000 });
    await this.audit.record(this.prisma, { action: 'position.exported', targetType: 'position', summary: `Downloaded a list of ${rows.length} positions` });
    return toCsv(rows, [{ header: 'Title', value: (r) => r.title }, { header: 'Code', value: (r) => r.code }, { header: 'Department', value: (r) => r.department.name }, { header: 'Grade', value: (r) => r.grade }, { header: 'Status', value: (r) => r.status }]);
  }

  create(dto: CreatePositionDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, dto);
      const row = await tx.position.create({ data: { ...dto, organisationId }, include: INCLUDE });
      await this.audit.record(tx, { action: 'position.created', targetType: 'position', targetId: row.id, targetLabel: row.title, summary: `Added the position ${row.title}`, changes: this.audit.diff({}, describe(row)) });
      return row;
    });
  }

  update(id: string, dto: UpdatePositionDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, tx);
      if (before.status === 'ARCHIVED') throw conflict('Restore this position before editing it.');
      await this.check(tx, dto, id);
      const after = await tx.position.update({ where: { id }, data: dto, include: INCLUDE });
      const changes = this.audit.diff(describe(before), describe(after));
      if (changes.length) {
        await this.audit.record(tx, { action: 'position.updated', targetType: 'position', targetId: id, targetLabel: after.title, summary: `Edited the position ${after.title}`, changes });
        await this.events.publish(tx, 'office.refresh', RequestContext.actor().organisationId, { kind: 'employee', ids: null });
      }
      return after;
    });
  }

  archive(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ARCHIVED') return;
      await tx.position.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.record(tx, { action: 'position.archived', targetType: 'position', targetId: id, targetLabel: row.title, summary: `Archived the position ${row.title}` });
    });
  }

  restore(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ACTIVE') return;
      const parentsActive = !!(await tx.department.count({ where: { id: row.department.id, status: 'ACTIVE' } }));
      if (!parentsActive) throw conflict('Restore the record this position belongs to first.');
      await tx.position.update({ where: { id }, data: { status: 'ACTIVE' } });
      await this.audit.record(tx, { action: 'position.restored', targetType: 'position', targetId: id, targetLabel: row.title, summary: `Restored the position ${row.title}` });
    });
  }

  private where(q: PositionQueryDto): Prisma.PositionWhereInput {
    return {
      organisationId: RequestContext.actor().organisationId,
      status: q.status ?? undefined,
      departmentId: q.departmentId ?? undefined,
      ...(q.search && { OR: [{ title: contains(q.search) }, { code: contains(q.search) }] }),
    };
  }

  private async check(tx: Db, dto: UpdatePositionDto, id?: string) {
    const { organisationId } = RequestContext.actor();
    if (dto.code && (await tx.position.count({ where: { organisationId, code: dto.code, id: { not: id } } }))) throw codeTaken();
    if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('departmentId', 'department');
  }
}
