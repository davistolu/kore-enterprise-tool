import { addDays, localDay, officeMoment, weekday } from '@kore/contracts';
import { randomUUID } from 'node:crypto';
import type { Db } from '../../src/database/prisma.service';
import { ACCOUNTS } from './accounts';
import { pick } from './foundation';

const ZONE = 'Africa/Lagos';
const SHIFTS = [
  { code: 'OFFICE', name: 'Office hours', start: '08:00', end: '17:00', breakMinutes: 60, days: [1, 2, 3, 4, 5], lateAfterMinutes: 10 },
  { code: 'WH-EARLY', name: 'Warehouse early', start: '06:00', end: '14:00', breakMinutes: 30, days: [1, 2, 3, 4, 5, 6], lateAfterMinutes: 5 },
  { code: 'WH-NIGHT', name: 'Warehouse night', start: '22:00', end: '06:00', breakMinutes: 30, days: [1, 2, 3, 4, 5], lateAfterMinutes: 5 },
];

/** Job positions of the people who also have a sign-in account, by the first part of their address. */
const JOBS: Record<string, string> = { admin: 'IT-HEAD', ceo: 'CEO', executive: 'COO', 'hr.admin': 'HR-HEAD', 'hr.manager': 'HR-MGR', 'finance.admin': 'FIN-HEAD', 'finance.manager': 'FIN-MGR', operations: 'OPS-MGR', manager: 'FLD-MGR', 'it.admin': 'IT-SYS', recruiter: 'HR-REC', procurement: 'PROC-OFF', employee: 'FLD-OFF', 'new.starter': 'OPS-COR', former: 'OPS-DRV' };

/** Staff with no account: first name, last name, position, branch, shift. */
const OTHERS: [string, string, string, string, string][] = [
  ['Adaeze', 'Obi', 'FIN-ACC', 'LAG-HQ', 'OFFICE'], ['Yemi', 'Alabi', 'EA', 'LAG-HQ', 'OFFICE'], ['Bola', 'Fashola', 'IT-SUP', 'LAG-HQ', 'OFFICE'], ['Uche', 'Madu', 'OPS-COR', 'LAG-HQ', 'OFFICE'], ['Sade', 'Olawale', 'FIN-ACC', 'LAG-HQ', 'OFFICE'],
  ['Femi', 'Balogun', 'OPS-DRV', 'LAG-HQ', 'OFFICE'], ['Grace', 'Effiong', 'OPS-COR', 'ABJ', 'OFFICE'], ['Yakubu', 'Bello', 'OPS-DRV', 'ABJ', 'OFFICE'],
  ['Aisha', 'Mohammed', 'FLD-AGR', 'KAN', 'OFFICE'], ['Sani', 'Abubakar', 'FLD-OFF', 'KAN', 'OFFICE'], ['Rakiya', 'Umar', 'FLD-OFF', 'KAN', 'OFFICE'],
  ['Tunde', 'Ogunleye', 'WH-SUP', 'IBD-WH', 'WH-EARLY'], ['Ifeanyi', 'Okoro', 'WH-AST', 'IBD-WH', 'WH-EARLY'], ['Kemi', 'Adebayo', 'WH-AST', 'IBD-WH', 'WH-EARLY'], ['Jide', 'Salami', 'WH-AST', 'IBD-WH', 'WH-NIGHT'], ['Patience', 'Edet', 'WH-AST', 'IBD-WH', 'WH-NIGHT'],
];

/** The same numbers every time, so everyone's sample data matches. */
function dice(seed: number) {
  let x = seed;
  return () => (x = (x * 48_271) % 2_147_483_647) / 2_147_483_647;
}

export async function seedPeople(tx: Db) {
  const org = await tx.organisation.findFirstOrThrow();
  const organisationId = org.id;
  const map = <T extends { id: string }>(rows: T[], key: (r: T) => string) => new Map(rows.map((r) => [key(r), r]));
  const branches = map(await tx.branch.findMany(), (b) => b.code);
  const positions = map(await tx.position.findMany(), (p) => p.code);
  const users = map(await tx.user.findMany(), (u) => u.email);
  const departments = map(await tx.department.findMany(), (d) => d.id);
  const shifts = new Map<string, { id: string; start: string; end: string; days: number[] }>();
  for (const s of SHIFTS) shifts.set(s.code, await tx.shift.create({ data: { ...s, organisationId } }));

  const people = [
    ...ACCOUNTS.map((a) => ({ firstName: a.firstName, lastName: a.lastName, position: pick(new Map(Object.entries(JOBS)), a.email.split('@')[0]), branch: a.branch, shift: 'OFFICE', email: a.email as string | null, left: a.status === 'SUSPENDED', starting: a.status === 'INVITED' })),
    ...OTHERS.map(([firstName, lastName, position, branch, shift]) => ({ firstName, lastName, position, branch, shift, email: null as string | null, left: false, starting: false })),
  ];
  const today = localDay(new Date(), ZONE);
  const date = (day: string) => new Date(`${day}T00:00:00Z`);
  let no = org.lastStaffNo;
  const made: { id: string; departmentId: string; userId: string | null; branchId: string; shift: { start: string; end: string; days: number[] } }[] = [];
  for (const [i, p] of people.entries()) {
    const position = pick(positions, p.position);
    const shift = pick(shifts, p.shift);
    const start = p.starting ? addDays(today, 7) : addDays(today, -(90 + i * 37));
    const e = await tx.employee.create({
      data: {
        organisationId, staffNumber: `${org.staffPrefix}-${String(++no).padStart(4, '0')}`, firstName: p.firstName, lastName: p.lastName, workEmail: p.email, status: p.left ? 'LEFT' : p.starting ? 'ONBOARDING' : 'ACTIVE', employmentType: p.position === 'WH-AST' ? 'CONTRACT' : 'FULL_TIME',
        startDate: date(start), endDate: p.left ? date(addDays(today, -20)) : null, branchId: pick(branches, p.branch).id, departmentId: position.departmentId, positionId: position.id, shiftId: shift.id, userId: p.email ? pick(users, p.email).id : null,
        history: { create: [{ to: p.starting ? 'ONBOARDING' : 'ACTIVE', effectiveOn: date(start), byName: 'Setup' }, ...(p.left ? [{ from: 'ACTIVE' as const, to: 'LEFT' as const, reason: 'Took a job closer to home', effectiveOn: date(addDays(today, -20)), byName: 'Ngozi Eze' }] : [])] },
      },
    });
    if (!p.left && !p.starting) made.push({ id: e.id, departmentId: e.departmentId, userId: e.userId, branchId: e.branchId, shift });
  }
  await tx.organisation.update({ where: { id: organisationId }, data: { lastStaffNo: no } });

  // Everyone reports to the head of their department, and each head to the one above.
  const headOf = (departmentId: string | null): string | null => {
    const d = departmentId ? departments.get(departmentId) : null;
    if (!d) return null;
    return made.find((m) => m.userId && m.userId === d.headUserId)?.id ?? headOf(d.parentId);
  };
  for (const m of made) {
    const head = headOf(m.departmentId);
    const managerId = head === m.id ? headOf(departments.get(m.departmentId)?.parentId ?? null) : head;
    if (managerId) await tx.employee.update({ where: { id: m.id }, data: { managerId } });
  }

  // Three weeks of made-up attendance up to yesterday. Marked as simulated, like anything from a pretend reader.
  const roll = dice(20_261);
  const entries: { id: string; employeeId: string; branchId: string; punch: 'IN' | 'OUT' | 'BREAK_START' | 'BREAK_END'; at: Date; workDay: Date; method: string; device: string; simulated: boolean }[] = [];
  for (let day = addDays(today, -21); day < today; day = addDays(day, 1)) {
    for (const m of made) {
      if (!m.shift.days.includes(weekday(day)) || roll() < 0.05) continue;
      const add = (punch: 'IN' | 'OUT' | 'BREAK_START' | 'BREAK_END', at: Date) => entries.push({ id: randomUUID(), employeeId: m.id, branchId: m.branchId, punch, at, workDay: date(day), method: 'CARD', device: 'Sample reader', simulated: true });
      const plus = (d: Date, minutes: number) => new Date(d.getTime() + minutes * 60_000);
      const start = officeMoment(day, m.shift.start, ZONE);
      const end = officeMoment(m.shift.end <= m.shift.start ? addDays(day, 1) : day, m.shift.end, ZONE);
      add('IN', plus(start, roll() < 0.12 ? 15 + Math.floor(roll() * 40) : -Math.floor(roll() * 20)));
      const lunch = plus(start, 240 + Math.floor(roll() * 20));
      add('BREAK_START', lunch);
      add('BREAK_END', plus(lunch, 30 + Math.floor(roll() * 25)));
      const out = plus(end, roll() < 0.15 ? 40 + Math.floor(roll() * 80) : Math.floor(roll() * 15));
      if (roll() > 0.03 && out < new Date()) add('OUT', out);
    }
  }
  await tx.attendanceEntry.createMany({ data: entries });
}
