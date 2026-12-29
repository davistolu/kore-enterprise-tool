import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../../common/context/request-context';
import { conflict, notFound } from '../../../common/errors';
import { contains, orderBy, paginate } from '../../../common/pagination';
import { toCsv } from '../../../common/utils/csv';
import { type Db, PrismaService } from '../../../database/prisma.service';
import type { Prisma } from '../../../generated/prisma/client';
import { EventBus } from '../../../infrastructure/events/event-bus';
import { AuditService } from '../../audit-logs/audit.service';
import { assertNothingInside, chooseFromList, codeTaken } from '../structure';
import type { CreateBranchDto, BranchQueryDto, UpdateBranchDto } from './branches.dto';

const INCLUDE = { company: { select: { id: true, name: true } }, _count: { select: { locations: { where: { status: 'ACTIVE' } }, departments: { where: { status: 'ACTIVE' } }, users: true } } } satisfies Prisma.BranchInclude;
type Row = Prisma.BranchGetPayload<{ include: typeof INCLUDE }>;

/** What the audit log shows, in the words people see on screen. */
const describe = (r: Row) => ({ Name: r.name, Code: r.code, Company: r.company.name, Address: r.address, City: r.city, State: r.state, Country: r.country, Phone: r.phone, 'Head office': r.isHeadOffice });

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  list(q: BranchQueryDto) {
    const where = this.where(q);
    const order = orderBy<Prisma.BranchOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }), createdAt: (d) => ({ createdAt: d }), city: (d) => ({ city: { sort: d, nulls: 'last' } }), }, 'name:asc');
    return paginate(q, (p) => this.prisma.branch.findMany({ where, include: INCLUDE, orderBy: order, ...p }), () => this.prisma.branch.count({ where }));
  }

  async get(id: string, db: Db = this.prisma): Promise<Row> {
    const row = await db.branch.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: INCLUDE });
    if (!row) throw notFound('branch');
    return row;
  }

  async export(q: BranchQueryDto) {
    const rows = await this.prisma.branch.findMany({ where: this.where(q), include: INCLUDE, orderBy: { name: 'asc' }, take: 10_000 });
    await this.audit.record(this.prisma, { action: 'branch.exported', targetType: 'branch', summary: `Downloaded a list of ${rows.length} branches` });
    return toCsv(rows, [{ header: 'Name', value: (r) => r.name }, { header: 'Code', value: (r) => r.code }, { header: 'Company', value: (r) => r.company.name }, { header: 'City', value: (r) => r.city }, { header: 'State', value: (r) => r.state }, { header: 'Phone', value: (r) => r.phone }, { header: 'Status', value: (r) => r.status }]);
  }

  create(dto: CreateBranchDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, dto);
      const row = await tx.branch.create({ data: { ...dto, organisationId }, include: INCLUDE });
      if (row.isHeadOffice) await this.clearOtherHeadOffices(tx, row);
      await this.audit.record(tx, { action: 'branch.created', targetType: 'branch', targetId: row.id, targetLabel: row.name, summary: `Added the branch ${row.name}`, changes: this.audit.diff({}, describe(row)) });
      return row;
    });
  }

  update(id: string, dto: UpdateBranchDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, tx);
      if (before.status === 'ARCHIVED') throw conflict('Restore this branch before editing it.');
      await this.check(tx, dto, id);
      const after = await tx.branch.update({ where: { id }, data: dto, include: INCLUDE });
      if (after.isHeadOffice) await this.clearOtherHeadOffices(tx, after);
      const changes = this.audit.diff(describe(before), describe(after));
      if (changes.length) {
        await this.audit.record(tx, { action: 'branch.updated', targetType: 'branch', targetId: id, targetLabel: after.name, summary: `Edited the branch ${after.name}`, changes });
        await this.events.publish(tx, 'office.refresh', RequestContext.actor().organisationId, { kind: 'office', ids: [id] });
      }
      return after;
    });
  }

  archive(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ARCHIVED') return;
      assertNothingInside('branch', { location: await tx.location.count({ where: { branchId: id, status: 'ACTIVE' } }), department: await tx.department.count({ where: { branchId: id, status: 'ACTIVE' } }) });
      await tx.branch.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.record(tx, { action: 'branch.archived', targetType: 'branch', targetId: id, targetLabel: row.name, summary: `Archived the branch ${row.name}` });
    });
  }

  restore(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ACTIVE') return;
      const parentsActive = !!(await tx.company.count({ where: { id: row.company.id, status: 'ACTIVE' } }));
      if (!parentsActive) throw conflict('Restore the record this branch belongs to first.');
      await tx.branch.update({ where: { id }, data: { status: 'ACTIVE' } });
      await this.audit.record(tx, { action: 'branch.restored', targetType: 'branch', targetId: id, targetLabel: row.name, summary: `Restored the branch ${row.name}` });
    });
  }

  private where(q: BranchQueryDto): Prisma.BranchWhereInput {
    return {
      organisationId: RequestContext.actor().organisationId,
      status: q.status ?? undefined,
      companyId: q.companyId ?? undefined,
      ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }, { city: contains(q.search) }] }),
    };
  }

  private async check(tx: Db, dto: UpdateBranchDto, id?: string) {
    const { organisationId } = RequestContext.actor();
    if (dto.code && (await tx.branch.count({ where: { organisationId, code: dto.code, id: { not: id } } }))) throw codeTaken();
    if (dto.companyId && !(await tx.company.count({ where: { id: dto.companyId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('companyId', 'company');
  }

  /** Each company has at most one head office. */
  private async clearOtherHeadOffices(tx: Db, branch: Row) {
    await tx.branch.updateMany({ where: { companyId: branch.companyId, isHeadOffice: true, id: { not: branch.id } }, data: { isHeadOffice: false } });
  }
}
