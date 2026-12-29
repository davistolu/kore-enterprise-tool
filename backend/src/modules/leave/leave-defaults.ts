import type { Db } from '../../database/prisma.service';

/** A starting point for a new company, based on common Nigerian practice. HR checks these against its own contracts. */
export const DEFAULT_LEAVE_TYPES = [
  { name: 'Annual leave', code: 'ANNUAL', daysPerYear: 20, carryOverDays: 5, paid: true, noticeDays: 7 },
  { name: 'Sick leave', code: 'SICK', daysPerYear: 12, carryOverDays: 0, paid: true, noticeDays: 0 },
  { name: 'Maternity leave', code: 'MATERNITY', daysPerYear: 60, carryOverDays: 0, paid: true, noticeDays: 30 },
  { name: 'Paternity leave', code: 'PATERNITY', daysPerYear: 10, carryOverDays: 0, paid: true, noticeDays: 14 },
  { name: 'Compassionate leave', code: 'COMPASSIONATE', daysPerYear: 5, carryOverDays: 0, paid: true, noticeDays: 0 },
  { name: 'Unpaid leave', code: 'UNPAID', daysPerYear: null, carryOverDays: 0, paid: false, noticeDays: 7 },
];

/** Nigerian public holidays with a known date. The Islamic ones are announced each year, so HR adds those. */
export function knownHolidays(year: number): { day: string; name: string }[] {
  const easter = easterSunday(year);
  const on = (offset: number) => new Date(easter + offset * 86_400_000).toISOString().slice(0, 10);
  return [
    { day: `${year}-01-01`, name: 'New Year’s Day' }, { day: on(-2), name: 'Good Friday' }, { day: on(1), name: 'Easter Monday' }, { day: `${year}-05-01`, name: 'Workers’ Day' },
    { day: `${year}-06-12`, name: 'Democracy Day' }, { day: `${year}-10-01`, name: 'Independence Day' }, { day: `${year}-12-25`, name: 'Christmas Day' }, { day: `${year}-12-26`, name: 'Boxing Day' },
  ];
}

/** The usual church calendar sum (Meeus). */
function easterSunday(y: number): number {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}

/** Leave types and holidays for a company that is just starting. */
export async function addLeaveDefaults(tx: Db, organisationId: string, year: number) {
  await tx.leaveType.createMany({ data: DEFAULT_LEAVE_TYPES.map((t) => ({ ...t, organisationId })) });
  await tx.publicHoliday.createMany({ data: [year, year + 1].flatMap(knownHolidays).map((h) => ({ organisationId, name: h.name, day: new Date(h.day) })) });
}
