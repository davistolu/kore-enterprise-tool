import { addDays, weekday } from '@kore/contracts';

/** Plain sums with no database, so every rule about leave can be read and tested in one place. */

const WEEKDAYS = [1, 2, 3, 4, 5];
export const yearOf = (day: string) => Number(day.slice(0, 4));

/** The days someone would have worked, which are the only ones that cost leave. */
export function workingDays(from: string, to: string, shiftDays: number[] | null, holidays: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if ((shiftDays ?? WEEKDAYS).includes(weekday(d)) && !holidays.has(d)) out.push(d);
  return out;
}

export interface TypeRules {
  daysPerYear: number | null;
  carryOverDays: number;
  /** Nothing is carried in from before the company started using this kind of leave here. */
  firstYear: number;
}
export interface Used {
  /** Days taken or booked, by year. */
  approved: ReadonlyMap<number, number>;
  pending: ReadonlyMap<number, number>;
  adjusted: ReadonlyMap<number, number>;
}
export interface Balance {
  allowance: number;
  carriedOver: number;
  adjusted: number;
  used: number;
  pending: number;
  left: number;
}

const halves = (n: number) => Math.round(n * 2) / 2;

/** A full year's days, or a share by month for someone who joined or left part-way. Joining by the 15th counts that month. */
export function allowance(perYear: number, year: number, startDate: string, endDate: string | null): number {
  if (yearOf(startDate) > year || (endDate && yearOf(endDate) < year)) return 0;
  const first = yearOf(startDate) === year ? Number(startDate.slice(5, 7)) + (Number(startDate.slice(8)) > 15 ? 1 : 0) : 1;
  const last = endDate && yearOf(endDate) === year ? Number(endDate.slice(5, 7)) - (Number(endDate.slice(8)) < 15 ? 1 : 0) : 12;
  return halves((perYear * Math.max(0, last - first + 1)) / 12);
}

/** Null when the leave has no limit. */
export function balance(t: TypeRules, u: Used, year: number, startDate: string, endDate: string | null): Balance | null {
  if (t.daysPerYear === null) return null;
  let carriedOver = 0;
  for (let y = Math.max(t.firstYear, yearOf(startDate)); ; y++) {
    const given = allowance(t.daysPerYear, y, startDate, endDate);
    const adjusted = u.adjusted.get(y) ?? 0;
    const used = u.approved.get(y) ?? 0;
    const pending = u.pending.get(y) ?? 0;
    const left = given + carriedOver + adjusted - used - pending;
    if (y >= year) return y === year ? { allowance: given, carriedOver, adjusted, used, pending, left } : { allowance: 0, carriedOver: 0, adjusted: 0, used: 0, pending: 0, left: 0 };
    carriedOver = Math.min(Math.max(left, 0), t.carryOverDays);
  }
}

/** Joins days into ranges, bridging weekends and holidays inside one request. */
export function ranges(requests: { days: string[] }[]): { from: string; to: string }[] {
  return requests.flatMap((r) => (r.days.length ? [{ from: r.days[0]!, to: r.days.at(-1)! }] : [])).sort((a, b) => a.from.localeCompare(b.from));
}
