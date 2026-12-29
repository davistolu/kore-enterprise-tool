import { addDays, localDay } from '@kore/contracts';
import type { Db } from '../../src/database/prisma.service';
import { addLeaveDefaults } from '../../src/modules/leave/leave-defaults';
import { workingDays } from '../../src/modules/leave/leave-rules';
import { pick } from './foundation';

/** Who, which leave, first day from today, length in days, and the answer so far. */
const SAMPLES: [string, string, number, number, 'PENDING' | 'APPROVED' | 'REJECTED', string | null][] = [
  ['Uche', 'ANNUAL', -1, 4, 'APPROVED', 'Family visit'], ['Sade', 'SICK', -9, 2, 'APPROVED', null], ['Rakiya', 'ANNUAL', 12, 5, 'PENDING', 'Wedding in Kaduna'],
  ['Femi', 'ANNUAL', 20, 10, 'PENDING', null], ['Aisha', 'COMPASSIONATE', 2, 3, 'PENDING', 'Family funeral'], ['Tunde', 'ANNUAL', 9, 5, 'APPROVED', null], ['Bola', 'ANNUAL', 8, 14, 'REJECTED', 'Travel'],
];

export async function seedLeave(tx: Db) {
  const { id: organisationId, timezone } = await tx.organisation.findFirstOrThrow();
  const today = localDay(new Date(), timezone);
  await addLeaveDefaults(tx, organisationId, Number(today.slice(0, 4)));
  const types = new Map((await tx.leaveType.findMany()).map((t) => [t.code, t]));
  const holidays = new Set((await tx.publicHoliday.findMany()).map((h) => h.day.toISOString().slice(0, 10)));
  for (const [firstName, code, start, length, status, reason] of SAMPLES) {
    const e = await tx.employee.findFirst({ where: { firstName, status: 'ACTIVE' }, include: { shift: true } });
    if (!e) continue;
    const [from, to] = [addDays(today, start), addDays(today, start + length - 1)];
    const days = workingDays(from, to, e.shift?.days ?? null, holidays);
    if (!days.length) continue;
    await tx.leaveRequest.create({
      data: {
        employeeId: e.id, typeId: pick(types, code).id, from: new Date(from), to: new Date(to), reason, status, requestedBy: 'Ngozi Eze', ...(status !== 'PENDING' && { decidedBy: 'Samuel Ojo', decidedAt: new Date(), decisionNote: status === 'REJECTED' ? 'Two others in IT are away that week.' : null }),
        days: { create: days.map((d) => ({ day: new Date(d), amount: 1 })) },
      },
    });
  }
}
