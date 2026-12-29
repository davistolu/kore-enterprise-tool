import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../../common/context/request-context';
import { conflict, notFound } from '../../../common/errors';
import { contains, orderBy, paginate } from '../../../common/pagination';
import { toCsv } from '../../../common/utils/csv';
import { type Db, PrismaService } from '../../../database/prisma.service';
import type { Prisma } from '../../../generated/prisma/client';
import { EventBus } from '../../../infrastructure/events/event-bus';
import { AuditService } from '../../audit-logs/audit.service';
import { assertNoLoop, assertNothingInside, chooseFromList, codeTaken } from '../structure';
import type { CreateDepartmentDto, DepartmentQueryDto, UpdateDepartmentDto } from './departments.dto';

const INCLUDE = { company: { select: { id: true, name: true } }, branch: { select: { id: true, name: true } }, parent: { select: { id: true, name: true } }, head: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { positions: { where: { status: 'ACTIVE' } }, users: true } } } satisfies Prisma.DepartmentInclude;
type Row = Prisma.DepartmentGetPayload<{ include: typeof INCLUDE }>;

/** What the audit log shows, in the words people see on screen. */
const describe = (r: Row) => ({ Name: r.name, Code: r.code, Company: r.company.name, Branch: r.branch?.name, 'Reports to': r.parent?.name, Head: r.head && `${r.head.firstName} ${r.head.lastName}`, Description: r.description });

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  list(q: DepartmentQueryDto) {
    const where = this.where(q);
    const order = orderBy<Prisma.DepartmentOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }), createdAt: (d) => ({ createdAt: d }), company: (d) => ({ company: { name: d } }), }, 'name:asc');
    return paginate(q, (p) => this.prisma.department.findMany({ where, include: INCLUDE, orderBy: order, ...p }), () => this.prisma.department.count({ where }));
  }

  async get(id: string, db: Db = this.prisma): Promise<Row> {
    const row = await db.department.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: INCLUDE });
    if (!row) throw notFound('department');
    return row;
  }

  async export(q: DepartmentQueryDto) {
    const rows = await this.prisma.department.findMany({ where: this.where(q), include: INCLUDE, orderBy: { name: 'asc' }, take: 10_000 });
    await this.audit.record(this.prisma, { action: 'department.exported', targetType: 'department', summary: `Downloaded a list of ${rows.length} departments` });
    return toCsv(rows, [{ header: 'Name', value: (r) => r.name }, { header: 'Code', value: (r) => r.code }, { header: 'Company', value: (r) => r.company.name }, { header: 'Branch', value: (r) => r.branch?.name }, { header: 'Reports to', value: (r) => r.parent?.name }, { header: 'Head', value: (r) => r.head && `${r.head.firstName} ${r.head.lastName}` }, { header: 'Status', value: (r) => r.status }]);
  }

  create(dto: CreateDepartmentDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, dto);
      const row = await tx.department.create({ data: { ...dto, organisationId }, include: INCLUDE });
      await this.audit.record(tx, { action: 'department.created', targetType: 'department', targetId: row.id, targetLabel: row.name, summary: `Added the department ${row.name}`, changes: this.audit.diff({}, describe(row)) });
      return row;
    });
  }

  update(id: string, dto: UpdateDepartmentDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, tx);
      if (before.status === 'ARCHIVED') throw conflict('Restore this department before editing it.');
      await this.check(tx, dto, id);
      const after = await tx.department.update({ where: { id }, data: dto, include: INCLUDE });
      const changes = this.audit.diff(describe(before), describe(after));
      if (changes.length) {
        await this.audit.record(tx, { action: 'department.updated', targetType: 'department', targetId: id, targetLabel: after.name, summary: `Edited the department ${after.name}`, changes });
        await this.events.publish(tx, 'office.refresh', RequestContext.actor().organisationId, { kind: 'employee', ids: null });
      }
      return after;
    });
  }

  archive(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ARCHIVED') return;
      assertNothingInside('department', { position: await tx.position.count({ where: { departmentId: id, status: 'ACTIVE' } }), 'sub-department': await tx.department.count({ where: { parentId: id, status: 'ACTIVE' } }), member: await tx.user.count({ where: { departmentId: id, status: { not: 'SUSPENDED' } } }) });
      await tx.department.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.record(tx, { action: 'department.archived', targetType: 'department', targetId: id, targetLabel: row.name, summary: `Archived the department ${row.name}` });
    });
  }

  restore(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ACTIVE') return;
      const parentsActive = !!(await tx.company.count({ where: { id: row.company.id, status: 'ACTIVE' } })) && (!row.parent || !!(await tx.department.count({ where: { id: row.parent.id, status: 'ACTIVE' } })));
      if (!parentsActive) throw conflict('Restore the record this department belongs to first.');
      await tx.department.update({ where: { id }, data: { status: 'ACTIVE' } });
      await this.audit.record(tx, { action: 'department.restored', targetType: 'department', targetId: id, targetLabel: row.name, summary: `Restored the department ${row.name}` });
    });
  }

  private where(q: DepartmentQueryDto): Prisma.DepartmentWhereInput {
    return {
      organisationId: RequestContext.actor().organisationId,
      status: q.status ?? undefined,
      companyId: q.companyId ?? undefined, branchId: q.branchId ?? undefined,
      headUserId: q.withoutHead ? null : undefined,
      ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }),
    };
  }

  private async check(tx: Db, dto: UpdateDepartmentDto, id?: string) {
    const { organisationId } = RequestContext.actor();
    if (dto.code && (await tx.department.count({ where: { organisationId, code: dto.code, id: { not: id } } }))) throw codeTaken();
    if (dto.companyId && !(await tx.company.count({ where: { id: dto.companyId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('companyId', 'company');
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('branchId', 'branch');
    if (dto.headUserId && !(await tx.user.count({ where: { id: dto.headUserId, organisationId, status: { not: 'SUSPENDED' } } }))) throw chooseFromList('headUserId', 'person');
    if (dto.parentId) {
      if (!(await tx.department.count({ where: { id: dto.parentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('parentId', 'department');
      if (id) await assertNoLoop(id, dto.parentId, async (p) => (await tx.department.findUnique({ where: { id: p }, select: { parentId: true } }))?.parentId);
    }
  }
}
