import { describe, expect, it } from 'vitest';
import { type AccessEntry, assuranceOf, checkEvent, decideAccess, DEFAULT_ATTENDANCE_RULES as RULES, interpretTap, localDay, normaliseUid, officeMoment, type ShiftRules, summariseDay, weekday } from '../src';

const TZ = 'Africa/Lagos';
const at = (clock: string, day = '2026-12-28') => officeMoment(day, clock, TZ);
const DAY_SHIFT: ShiftRules = { start: '08:00', end: '17:00', breakMinutes: 60, days: [1, 2, 3, 4, 5], lateAfterMinutes: 10, earlyBeforeMinutes: 10, overtimeAfterMinutes: 30 };
const NIGHT: ShiftRules = { ...DAY_SHIFT, start: '22:00', end: '06:00' };

describe('time', () => {
  it('turns office time into UTC and back', () => {
    expect(at('08:00').toISOString()).toBe('2026-12-28T07:00:00.000Z');
    expect(localDay(new Date('2026-12-28T23:30:00Z'), TZ)).toBe('2026-12-29');
    expect(weekday('2026-12-28')).toBe(1);
  });
  it('handles a zone that changes its clocks', () => {
    expect(officeMoment('2026-01-15', '09:00', 'Europe/London').toISOString()).toBe('2026-01-15T09:00:00.000Z');
    expect(officeMoment('2026-07-15', '09:00', 'Europe/London').toISOString()).toBe('2026-07-15T08:00:00.000Z');
  });
});

describe('what a tap means', () => {
  const tap = (last: Parameters<typeof interpretTap>[0], when: Date, reader: 'ATTENDANCE' | 'BREAK' = 'ATTENDANCE') => interpretTap(last, when, reader, RULES, TZ);
  const inAt = { punch: 'IN' as const, at: at('08:00'), workDay: '2026-12-28' };
  it('checks in, ignores a second tap, then checks out', () => {
    expect(tap(null, at('08:00'))).toEqual({ kind: 'record', punch: 'IN', workDay: '2026-12-28' });
    expect(tap(inAt, new Date(inAt.at.getTime() + 20_000))).toEqual({ kind: 'repeat' });
    expect(tap(inAt, at('17:00'))).toEqual({ kind: 'record', punch: 'OUT', workDay: '2026-12-28' });
  });
  it('keeps a night shift on the day it began', () => {
    expect(tap({ punch: 'IN', at: at('22:00'), workDay: '2026-12-28' }, at('06:00', '2026-12-29'))).toEqual({ kind: 'record', punch: 'OUT', workDay: '2026-12-28' });
  });
  it('starts a new day after a forgotten check-out', () => {
    expect(tap(inAt, at('08:00', '2026-12-29'))).toEqual({ kind: 'record', punch: 'IN', workDay: '2026-12-29' });
  });
  it('starts a break straight after checking in, but still ignores a second tap on the break reader', () => {
    const soon = new Date(inAt.at.getTime() + 20_000);
    expect(tap(inAt, soon, 'BREAK')).toMatchObject({ kind: 'record', punch: 'BREAK_START' });
    expect(tap({ ...inAt, punch: 'BREAK_START', at: soon }, new Date(soon.getTime() + 20_000), 'BREAK')).toEqual({ kind: 'repeat' });
  });
  it('only allows breaks for someone who is in', () => {
    expect(tap(null, at('12:00'), 'BREAK')).toEqual({ kind: 'not-checked-in' });
    expect(tap(inAt, at('12:00'), 'BREAK')).toMatchObject({ punch: 'BREAK_START' });
    expect(tap({ ...inAt, punch: 'BREAK_START', at: at('12:00') }, at('12:40'), 'BREAK')).toMatchObject({ punch: 'BREAK_END' });
  });
});

describe('a day’s totals', () => {
  const sum = (punches: [Parameters<typeof summariseDay>[1][number]['punch'], string, string?][], shift: ShiftRules | null = DAY_SHIFT, now = at('23:00', '2026-12-29'), day = '2026-12-28') =>
    summariseDay(day, punches.map(([punch, clock, d]) => ({ punch, at: at(clock, d) })), shift, RULES, TZ, now);
  it('takes off the shift’s break and is on time', () => expect(sum([['IN', '08:05'], ['OUT', '17:00']])).toMatchObject({ status: 'PRESENT', workedMinutes: 475, breakMinutes: 60, lateMinutes: 0, earlyMinutes: 0, overtimeMinutes: 0 }));
  it('uses recorded breaks instead when there are any', () => expect(sum([['IN', '08:00'], ['BREAK_START', '12:00'], ['BREAK_END', '12:30'], ['OUT', '17:00']])).toMatchObject({ workedMinutes: 510, breakMinutes: 30 }));
  it('finds late arrival and early leaving', () => expect(sum([['IN', '08:25'], ['OUT', '15:00']])).toMatchObject({ status: 'LATE', lateMinutes: 25, earlyMinutes: 120 }));
  it('counts overtime past the threshold', () => {
    expect(sum([['IN', '08:00'], ['OUT', '19:00']]).overtimeMinutes).toBe(120);
    expect(sum([['IN', '08:00'], ['OUT', '17:20']]).overtimeMinutes).toBe(0);
  });
  it('handles a night shift', () => expect(sum([['IN', '22:00'], ['OUT', '06:00', '2026-12-29']], NIGHT)).toMatchObject({ status: 'PRESENT', workedMinutes: 420, earlyMinutes: 0 }));
  it('tells absent, expected, day off and forgotten apart', () => {
    expect(sum([]).status).toBe('ABSENT');
    expect(sum([], DAY_SHIFT, at('07:00')).status).toBe('EXPECTED');
    expect(sum([], DAY_SHIFT, at('23:00', '2026-12-28'), '2026-12-27').status).toBe('DAY_OFF');
    expect(sum([['IN', '08:00']], DAY_SHIFT, at('10:00')).status).toBe('WORKING');
    expect(sum([['IN', '08:00']]).status).toBe('NOT_CHECKED_OUT');
  });
});

describe('doors', () => {
  const UID = '04A1B2C3D4E5F6';
  const door = { id: 'd1', needs: 'BASIC' as const, mode: 'NORMAL' as const };
  const entry: AccessEntry = { uid: UID, doorId: 'd1', windows: [{ days: [1, 2, 3, 4, 5], from: '08:00', to: '18:00' }], validFrom: null, validUntil: null };
  const ask = (o: { uid?: string; door?: Partial<typeof door> & { needs?: 'BASIC' | 'STRONG'; mode?: 'NORMAL' | 'LOCKED' | 'OPEN' }; entry?: Partial<AccessEntry>; when?: Date; strong?: boolean } = {}) =>
    decideAccess(o.uid ?? UID, o.strong ? 'STRONG' : 'BASIC', { ...door, ...o.door }, [{ ...entry, ...o.entry }], o.when ?? at('10:00'), TZ);
  it('opens inside the allowed hours only', () => {
    expect(ask().granted).toBe(true);
    expect(ask({ when: at('19:00') })).toEqual({ granted: false, reason: 'WRONG_TIME' });
    expect(ask({ when: at('10:00', '2026-12-27') })).toEqual({ granted: false, reason: 'WRONG_TIME' });
  });
  it('handles hours that run past midnight', () => {
    const night = { windows: [{ days: [1], from: '22:00', to: '06:00' }] };
    expect(ask({ entry: night, when: at('23:00') }).granted).toBe(true);
    expect(ask({ entry: night, when: at('05:00', '2026-12-29') }).granted).toBe(true);
    expect(ask({ entry: night, when: at('05:00') }).granted).toBe(false);
  });
  it('says why it refused', () => {
    expect(ask({ uid: '04FFFFFFFFFFFF' }).reason).toBe('UNKNOWN_CARD');
    expect(ask({ entry: { doorId: 'd2' } }).reason).toBe('NOT_ALLOWED');
    expect(ask({ entry: { validUntil: '2026-12-01T00:00:00.000Z' } }).reason).toBe('EXPIRED');
  });
  it('never lets a card that can be copied open a high-security door', () => {
    expect(assuranceOf('NTAG215', true)).toBe('BASIC');
    expect(assuranceOf('DESFIRE_EV3', false)).toBe('BASIC');
    expect(ask({ door: { needs: 'STRONG' } }).reason).toBe('WEAK_CARD');
    expect(ask({ door: { needs: 'STRONG' }, strong: true }).granted).toBe(true);
  });
  it('lock down beats every card, and emergency opening lets everyone through', () => {
    expect(ask({ door: { mode: 'LOCKED' } }).reason).toBe('DOOR_LOCKED');
    expect(ask({ door: { mode: 'OPEN' }, uid: '00000000' }).granted).toBe(true);
  });
});

it('tidies card numbers', () => {
  expect(normaliseUid('04:a1:b2:c3:d4:e5:f6')).toBe('04A1B2C3D4E5F6');
  expect(normaliseUid('hello')).toBeNull();
});
it('refuses events it does not know or that are malformed', () => {
  const base = { id: '0199a0c0-0000-7000-8000-000000000001', at: '2026-12-28T07:00:00.000Z' };
  expect(checkEvent({ ...base, kind: 'run.program', data: {} }).ok).toBe(false);
  expect(checkEvent({ ...base, kind: 'card.blocked', data: { reason: '' } }).ok).toBe(false);
});
