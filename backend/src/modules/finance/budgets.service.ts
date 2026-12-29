import { Injectable } from '@nestjs/common';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { conflict, notFound } from '../../common/errors';
import { addUp, naira, num } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit-logs/audit.service';
import { chooseFromList } from '../organisation/structure';
import type { BudgetDto } from './finance.dto';

const REF = { select: { id: true, name: true } } as const;

/** What a department may spend, against what it has. A category with its own budget is left out of the department's general one. */
@Injectable()
export class BudgetsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private seen(actor: Actor): Prisma.BudgetWhereInput {
    return { organisationId: actor.organisationId, ...(actor.permissions.get('budgets.view') !== 'ALL' && { departmentId: actor.departmentId ?? '00000000-0000-0000-0000-000000000000' }) };
  }

  async list(year: number) {
    const rows = await this.prisma.budget.findMany({ where: { ...this.seen(RequestContext.actor()), year }, include: { department: REF, category: REF }, orderBy: [{ department: { name: 'asc' } }, { category: { name: 'asc' } }] });
    const spent = await this.spending(this.prisma, [...new Set(rows.map((r) => r.departmentId))], year);
    return rows.map((r) => {
      const named = rows.filter((x) => x.departmentId === r.departmentId && x.categoryId).map((x) => x.categoryId);
      const mine = spent.filter((s) => s.departmentId === r.departmentId && (r.categoryId ? s.categoryId === r.categoryId : !named.includes(s.categoryId)));
      const of = (status: string) => addUp(mine.filter((s) => s.status === status).map((s) => s._sum.amount));
      return { id: r.id, year, department: r.department, category: r.category, amount: num(r.amount), note: r.note, paid: of('PAID'), approved: of('APPROVED'), waiting: of('WAITING'), left: addUp([r.amount, -of('PAID'), -of('APPROVED')]) };
    });
  }

  private spending(db: Db, departmentIds: string[], year: number) {
    return db.expense.groupBy({ by: ['departmentId', 'categoryId', 'status'], where: { departmentId: { in: departmentIds }, status: { in: ['WAITING', 'APPROVED', 'PAID'] }, spentOn: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } }, _sum: { amount: true } });
  }

  /** What is left in the budget that covers one kind of spending. Null when none is set. */
  async room(db: Db, departmentId: string, categoryId: string, year: number) {
    const all = await db.budget.findMany({ where: { departmentId, year } });
    const b = all.find((x) => x.categoryId === categoryId) ?? all.find((x) => !x.categoryId);
    if (!b) return null;
    const named = all.map((x) => x.categoryId).filter(Boolean);
    const spent = (await this.spending(db, [departmentId], year)).filter((s) => s.status !== 'WAITING' && (b.categoryId ? s.categoryId === b.categoryId : !named.includes(s.categoryId)));
    return { year, amount: num(b.amount), used: addUp(spent.map((s) => s._sum.amount)), left: addUp([b.amount, ...spent.map((s) => -num(s._sum.amount))]) };
  }

  async save(id: string | null, dto: BudgetDto) {
    const { organisationId } = RequestContext.actor();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = id ? await tx.budget.findFirst({ where: { id, organisationId } }) : null;
        if (id && !before) throw notFound('budget');
        const department = await tx.department.findFirst({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } });
        if (!department) throw chooseFromList('departmentId', 'department');
        if (dto.categoryId && !(await tx.expenseCategory.count({ where: { id: dto.categoryId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('categoryId', 'category');
        const data = { ...dto, categoryId: dto.categoryId ?? null };
        const row = before ? await tx.budget.update({ where: { id: before.id }, data }) : await tx.budget.create({ data: { ...data, organisationId } });
        await this.audit.record(tx, { action: before ? 'budget.changed' : 'budget.set', targetType: 'budget', targetId: row.id, targetLabel: `${department.name} ${row.year}`, summary: `${before ? 'Changed' : 'Set'} ${department.name}’s ${row.year} budget`, changes: this.audit.diff(before ? { Amount: naira(before.amount) } : {}, { Amount: naira(row.amount) }) });
        return { id: row.id };
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw conflict('That budget is already set. Edit it instead.', { categoryId: 'Already has a budget this year.' });
      throw e;
    }
  }

  async remove(id: string) {
    const { organisationId } = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const b = await tx.budget.findFirst({ where: { id, organisationId }, include: { department: REF } });
      if (!b) throw notFound('budget');
      await tx.budget.delete({ where: { id } });
      await this.audit.record(tx, { action: 'budget.removed', targetType: 'budget', targetId: id, targetLabel: `${b.department.name} ${b.year}`, summary: `Removed a ${b.year} budget of ${naira(b.amount)} from ${b.department.name}` });
    });
  }
}
