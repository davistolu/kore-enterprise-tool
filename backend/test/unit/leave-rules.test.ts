import { describe, expect, it } from 'vitest';
import { knownHolidays } from '../../src/modules/leave/leave-defaults';
import { allowance, balance, type Used, workingDays } from '../../src/modules/leave/leave-rules';

const years = (o: Record<number, number> = {}) => new Map(Object.entries(o).map(([y, n]) => [Number(y), n]));
const used = (approved = {}, pending = {}, adjusted = {}): Used => ({ approved: years(approved), pending: years(pending), adjusted: years(adjusted) });
const annual = { daysPerYear: 20, carryOverDays: 5, firstYear: 2025 };

describe('leave sums', () => {
  it('counts only days someone would have worked', () => {
    // Friday 1 January 2027 to Monday 4 January, with New Year's Day off.
    expect(workingDays('2027-01-01', '2027-01-04', null, new Set(['2027-01-01']))).toEqual(['2027-01-04']);
    expect(workingDays('2027-01-01', '2027-01-04', [6, 7], new Set())).toEqual(['2027-01-02', '2027-01-03']);
  });

  it('gives a share to people who join or leave part-way', () => {
    expect(allowance(20, 2026, '2020-03-01', null)).toBe(20);
    expect(allowance(20, 2026, '2026-07-01', null)).toBe(10);
    expect(allowance(12, 2026, '2026-07-15', null)).toBe(6);
    expect(allowance(12, 2026, '2026-07-16', null)).toBe(5);
    expect(allowance(12, 2026, '2020-01-01', '2026-06-30')).toBe(6);
    expect(allowance(12, 2026, '2027-01-01', null)).toBe(0);
  });

  it('carries over what is left, up to the limit, and never a debt', () => {
    expect(balance(annual, used({ 2025: 12, 2026: 3 }, { 2026: 2 }, { 2026: 1 }), 2026, '2020-01-01', null)).toEqual({ allowance: 20, carriedOver: 5, adjusted: 1, used: 3, pending: 2, left: 21 });
    expect(balance(annual, used({ 2025: 18 }), 2026, '2020-01-01', null)!.carriedOver).toBe(2);
    expect(balance(annual, used({ 2025: 25 }), 2026, '2020-01-01', null)!.carriedOver).toBe(0);
    expect(balance(annual, used(), 2025, '2020-01-01', null)!.carriedOver).toBe(0);
    expect(balance({ ...annual, daysPerYear: null }, used(), 2026, '2020-01-01', null)).toBeNull();
  });

  it('finds Easter', () => {
    const find = (y: number) => knownHolidays(y).filter((h) => /Good|Easter/.test(h.name)).map((h) => h.day);
    expect(find(2024)).toEqual(['2024-03-29', '2024-04-01']);
    expect(find(2026)).toEqual(['2026-04-03', '2026-04-06']);
    expect(find(2027)).toEqual(['2027-03-26', '2027-03-29']);
  });
});
