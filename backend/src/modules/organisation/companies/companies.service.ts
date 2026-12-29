import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../../common/context/request-context';
import { conflict, notFound } from '../../../common/errors';
import { contains, orderBy, paginate } from '../../../common/pagination';
import { toCsv } from '../../../common/utils/csv';
import { type Db, PrismaService } from '../../../database/prisma.service';
import type { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../audit-logs/audit.service';
import { assertNoLoop, assertNothingInside, chooseFromList, codeTaken } from '../structure';
import type { CreateCompanyDto, CompanyQueryDto, UpdateCompanyDto } from './companies.dto';

const INCLUDE = { parent: { select: { id: true, name: true } }, _count: { select: { branches: { where: { status: 'ACTIVE' } }, departments: { where: { status: 'ACTIVE' } } } } } satisfies Prisma.CompanyInclude;
type Row = Prisma.CompanyGetPayload<{ include: typeof INCLUDE }>;

/** What the audit log shows, in the words people see on screen. */
const describe = (r: Row) => ({ Name: r.name, Code: r.code, Type: r.kind === 'PARENT' ? 'Parent company' : 'Subsidiary', 'Owned by': r.parent?.name, 'Registration number': r.registrationNumber, 'Tax number': r.taxNumber });

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(q: CompanyQueryDto) {
    const where = this.where(q);
    const order = orderBy<Prisma.CompanyOrderByWithRelationInput>(q.sort, { name: (d) => ({ name: d }), code: (d) => ({ code: d }), createdAt: (d) => ({ createdAt: d }),  }, 'name:asc');
    return paginate(q, (p) => this.prisma.company.findMany({ where, include: INCLUDE, orderBy: order, ...p }), () => this.prisma.company.count({ where }));
  }

  async get(id: string, db: Db = this.prisma): Promise<Row> {
    const row = await db.company.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, include: INCLUDE });
    if (!row) throw notFound('company');
    return row;
  }

  async export(q: CompanyQueryDto) {
    const rows = await this.prisma.company.findMany({ where: this.where(q), include: INCLUDE, orderBy: { name: 'asc' }, take: 10_000 });
    await this.audit.record(this.prisma, { action: 'company.exported', targetType: 'company', summary: `Downloaded a list of ${rows.length} companies` });
    return toCsv(rows, [{ header: 'Name', value: (r) => r.name }, { header: 'Code', value: (r) => r.code }, { header: 'Type', value: (r) => r.kind }, { header: 'Registration number', value: (r) => r.registrationNumber }, { header: 'Status', value: (r) => r.status }]);
  }

  create(dto: CreateCompanyDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, dto);
      const row = await tx.company.create({ data: { ...dto, organisationId }, include: INCLUDE });
      await this.audit.record(tx, { action: 'company.created', targetType: 'company', targetId: row.id, targetLabel: row.name, summary: `Added the company ${row.name}`, changes: this.audit.diff({}, describe(row)) });
      return row;
    });
  }

  update(id: string, dto: UpdateCompanyDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, tx);
      if (before.status === 'ARCHIVED') throw conflict('Restore this company before editing it.');
      await this.check(tx, dto, id);
      const after = await tx.company.update({ where: { id }, data: dto, include: INCLUDE });
      const changes = this.audit.diff(describe(before), describe(after));
      if (changes.length) await this.audit.record(tx, { action: 'company.updated', targetType: 'company', targetId: id, targetLabel: after.name, summary: `Edited the company ${after.name}`, changes });
      return after;
    });
  }

  archive(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ARCHIVED') return;
      assertNothingInside('company', { branch: await tx.branch.count({ where: { companyId: id, status: 'ACTIVE' } }), department: await tx.department.count({ where: { companyId: id, status: 'ACTIVE' } }), subsidiary: await tx.company.count({ where: { parentId: id, status: 'ACTIVE' } }) });
      await tx.company.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.record(tx, { action: 'company.archived', targetType: 'company', targetId: id, targetLabel: row.name, summary: `Archived the company ${row.name}` });
    });
  }

  restore(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.get(id, tx);
      if (row.status === 'ACTIVE') return;
      const parentsActive = !row.parent || !!(await tx.company.count({ where: { id: row.parent.id, status: 'ACTIVE' } }));
      if (!parentsActive) throw conflict('Restore the record this company belongs to first.');
      await tx.company.update({ where: { id }, data: { status: 'ACTIVE' } });
      await this.audit.record(tx, { action: 'company.restored', targetType: 'company', targetId: id, targetLabel: row.name, summary: `Restored the company ${row.name}` });
    });
  }

  private where(q: CompanyQueryDto): Prisma.CompanyWhereInput {
    return {
      organisationId: RequestContext.actor().organisationId,
      status: q.status ?? undefined,
      
      ...(q.search && { OR: [{ name: contains(q.search) }, { code: contains(q.search) }] }),
    };
  }

  private async check(tx: Db, dto: UpdateCompanyDto, id?: string) {
    const { organisationId } = RequestContext.actor();
    if (dto.code && (await tx.company.count({ where: { organisationId, code: dto.code, id: { not: id } } }))) throw codeTaken();
    if (dto.parentId) {
      if (!(await tx.company.count({ where: { id: dto.parentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('parentId', 'company');
      if (id) await assertNoLoop(id, dto.parentId, async (p) => (await tx.company.findUnique({ where: { id: p }, select: { parentId: true } }))?.parentId);
    }
  }
}
