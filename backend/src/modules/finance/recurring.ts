import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { addDays, localDay } from '@kore/contracts';
import { isoDay, naira, nextNumber, toDay } from '../../common/values';
import { PrismaService } from '../../database/prisma.service';
import type { Every } from '../../generated/prisma/client';
import { JobRunner } from '../../infrastructure/jobs/job-runner';
import { AuditService } from '../audit-logs/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

/** The next date in a series. `anchor` is the original day, so the 31st becomes 28 February and then 31 March. */
export function nextDate(day: string, every: Every, anchor: number): string {
  if (every === 'WEEK') return addDays(day, 7);
  const [y, m] = day.split('-').map(Number);
  const months = y * 12 + (m - 1) + { MONTH: 1, QUARTER: 3, YEAR: 12 }[every];
  const [ny, nm] = [Math.floor(months / 12), (months % 12) + 1];
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(anchor, last)).padStart(2, '0')}`;
}

/** Turns regular payments into expenses when they fall due. They were agreed when they were set up, so they start as approved. */
@Injectable()
export class RecurringExpenses implements OnApplicationBootstrap {
  private readonly log = new Logger('RegularPayments');
  constructor(private readonly prisma: PrismaService, private readonly jobs: JobRunner, private readonly audit: AuditService, private readonly notifications: NotificationsService) {}

  onApplicationBootstrap() {
    this.jobs.every('regular-payments', 3_600_000, () => this.run());
  }

  async run(now = new Date()) {
    const due = await this.prisma.recurringExpense.findMany({ where: { status: 'ACTIVE', nextOn: { lte: now } }, include: { organisation: { select: { timezone: true } } }, take: 500 });
    for (const r of due) {
      const today = localDay(now, r.organisation.timezone);
      let on = isoDay(r.nextOn)!;
      // Catches up if the server was off, one expense for each date it missed.
      for (let i = 0; on <= today && i < 60; i++) {
        const next = nextDate(on, r.every, r.anchorDay);
        await this.prisma.$transaction(async (tx) => {
          const { count } = await tx.recurringExpense.updateMany({ where: { id: r.id, status: 'ACTIVE', nextOn: toDay(on) }, data: { nextOn: toDay(next) } });
          if (!count) return;
          const e = await tx.expense.create({ data: { organisationId: r.organisationId, number: await nextNumber(tx, r.organisationId, 'EXP'), kind: 'PAYMENT', title: r.name, amount: r.amount, spentOn: toDay(on), categoryId: r.categoryId, departmentId: r.departmentId, vendorId: r.vendorId, recurringId: r.id, status: 'APPROVED', requestedBy: 'Regular payment' } });
          await this.audit.record(tx, { organisationId: r.organisationId, actor: { id: null, name: 'Korè Enterprise' }, action: 'expense.from_regular', targetType: 'expense', targetId: e.id, targetLabel: e.number, summary: `Added ${e.number} from the regular payment ${r.name}` });
          const payers = await tx.user.findMany({ where: { organisationId: r.organisationId, status: 'ACTIVE', roles: { some: { role: { permissions: { some: { permissionKey: 'expenses.pay' } } } } } }, select: { id: true } });
          await this.notifications.notify(tx, payers.map((p) => p.id), { category: 'approvals', title: `${r.name} is due`, body: naira(r.amount), link: `/spending/${e.id}`, dedupeKey: `${e.id}:due` });
        }).catch((e: Error) => this.log.warn(`${r.name}: ${e.message}`));
        on = next;
      }
    }
  }
}
