import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { invalid } from '../../common/errors';
import { type ListQueryDto, paginate } from '../../common/pagination';
import { naira, num } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit-logs/audit.service';
import { chooseFromList } from '../organisation/structure';
import type { PettyEntryDto } from './finance.dto';

@Injectable()
export class PettyCashService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async balances() {
    const rows = await this.prisma.pettyCashEntry.groupBy({ by: ['boxId'], where: { box: { organisationId: RequestContext.actor().organisationId } }, _sum: { amount: true } });
    return Object.fromEntries(rows.map((r) => [r.boxId, num(r._sum.amount)]));
  }

  async entries(boxId: string, q: ListQueryDto) {
    const where = { boxId, box: { organisationId: RequestContext.actor().organisationId } };
    const page = await paginate(q, (p) => this.prisma.pettyCashEntry.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...p }), () => this.prisma.pettyCashEntry.count({ where }));
    return { ...page, data: page.data.map((e) => ({ ...e, amount: num(e.amount) })) };
  }

  async add(boxId: string, dto: PettyEntryDto) {
    await this.prisma.$transaction(async (tx) => {
      if (dto.way === 'OUT') return this.take(tx, boxId, dto.amount, dto.text);
      const box = await this.lock(tx, boxId);
      await tx.pettyCashEntry.create({ data: { boxId, amount: dto.amount, text: dto.text, byName: RequestContext.actor().name } });
      await this.audit.record(tx, { action: 'petty_cash.added', targetType: 'petty_cash_box', targetId: boxId, targetLabel: box.name, summary: `Put ${naira(dto.amount)} into ${box.name}`, changes: this.audit.diff({}, { For: dto.text }) });
    });
  }

  /** The box is locked first, so two payments at once can't take the same money. */
  private async lock(tx: Db, boxId: string) {
    await tx.$queryRaw`SELECT 1 FROM petty_cash_boxes WHERE id = ${boxId}::uuid FOR UPDATE`;
    const box = await tx.pettyCashBox.findFirst({ where: { id: boxId, organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' } });
    if (!box) throw chooseFromList('boxId', 'petty cash box');
    return box;
  }

  async take(tx: Db, boxId: string, amount: number, text: string, expenseId?: string) {
    const box = await this.lock(tx, boxId);
    const { _sum } = await tx.pettyCashEntry.aggregate({ where: { boxId }, _sum: { amount: true } });
    if (num(_sum.amount) < amount) throw invalid(`${box.name} only has ${naira(_sum.amount)}.`, { amount: 'More than is in the box.', boxId: 'Not enough money in this box.' });
    await tx.pettyCashEntry.create({ data: { boxId, amount: -amount, text, expenseId, byName: RequestContext.actor().name } });
    await this.audit.record(tx, { action: 'petty_cash.taken', targetType: 'petty_cash_box', targetId: boxId, targetLabel: box.name, summary: `Took ${naira(amount)} from ${box.name}`, changes: this.audit.diff({}, { For: text }) });
  }
}
