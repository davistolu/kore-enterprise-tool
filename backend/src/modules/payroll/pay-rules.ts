import { addDays } from '@kore/contracts';
import { addUp, money2 } from '../../common/values';

export interface PayPart { name: string; kind: 'EARNING' | 'DEDUCTION'; calculation: 'FIXED' | 'PERCENT_OF_BASIC'; amount: number }
export interface PayInput {
  basic: number;
  parts: PayPart[];
  extras: { name: string; kind: 'EARNING' | 'DEDUCTION'; amount: number }[];
  /** First and last day of the month, and of the person's time here. */
  month: { from: string; to: string };
  startDate: string;
  endDate: string | null;
  /** Days of unpaid leave, and how many days they would have worked. */
  unpaidDays: number;
  workDays: number;
}
export interface PayLine { kind: 'EARNING' | 'DEDUCTION'; name: string; amount: number }

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

/**
 * One person's pay for one month. Someone who starts or leaves part way through is paid for the calendar days they were here.
 * Percentages are of the basic pay earned that month. One-off amounts are never reduced.
 */
export function workOutPay(p: PayInput) {
  const from = p.startDate > p.month.from ? p.startDate : p.month.from;
  const to = p.endDate && p.endDate < p.month.to ? p.endDate : p.month.to;
  const share = Math.max(0, from > to ? 0 : daysBetween(from, to)) / daysBetween(p.month.from, p.month.to);
  const basic = money2(p.basic * share);
  const lines: PayLine[] = [{ kind: 'EARNING', name: share < 1 ? `Basic pay (${Math.round(share * daysBetween(p.month.from, p.month.to))} days)` : 'Basic pay', amount: basic }];
  for (const x of p.parts) {
    const amount = money2(x.calculation === 'FIXED' ? x.amount * share : (basic * x.amount) / 100);
    if (amount) lines.push({ kind: x.kind, name: x.name, amount });
  }
  if (p.unpaidDays > 0 && p.workDays > 0) {
    const regular = addUp(lines.filter((l) => l.kind === 'EARNING').map((l) => l.amount));
    // Never more than the month's pay, however the days fall.
    lines.push({ kind: 'DEDUCTION', name: `Unpaid leave (${p.unpaidDays} ${p.unpaidDays === 1 ? 'day' : 'days'})`, amount: Math.min(regular, money2((regular * p.unpaidDays) / p.workDays)) });
  }
  for (const x of p.extras) lines.push({ kind: x.kind, name: x.name, amount: x.amount });
  const gross = addUp(lines.filter((l) => l.kind === 'EARNING').map((l) => l.amount));
  const deductions = addUp(lines.filter((l) => l.kind === 'DEDUCTION').map((l) => l.amount));
  return { basic, gross, deductions, net: addUp([gross, -deductions]), lines };
}

/** Days in the month this person's shift covers. Monday to Friday without one. */
export function daysOfWork(from: string, to: string, days: number[] | null | undefined) {
  const on = new Set(days?.length ? days : [1, 2, 3, 4, 5]);
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (on.has(new Date(`${d}T00:00:00Z`).getUTCDay() || 7)) n++;
  return n;
}

export const monthOf = (year: number, month: number) => {
  const mm = String(month).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}` };
};
export const monthName = (year: number, month: number) => new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
