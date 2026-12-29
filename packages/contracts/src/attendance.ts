import { addDays, localDay, minutesBetween, officeMoment, weekday } from './time';

/** The office saves what happened. These rules work out what it means, the same way in the office and in the cloud. */

export const PUNCHES = ['IN', 'OUT', 'BREAK_START', 'BREAK_END'] as const;
export type Punch = (typeof PUNCHES)[number];

export interface ShiftRules {
  /** HH:mm at the office. An end at or before the start means the shift finishes the next day. */
  start: string;
  end: string;
  breakMinutes: number;
  /** 1 Monday to 7 Sunday. */
  days: number[];
  lateAfterMinutes: number;
  earlyBeforeMinutes: number;
  /** Extra time only counts once there is at least this much of it. */
  overtimeAfterMinutes: number;
}

export interface AttendanceRules {
  /** A second tap inside this time is treated as the same tap. */
  repeatTapSeconds: number;
  /** Someone still checked in after this long is taken to have forgotten to check out. */
  forgottenAfterHours: number;
}
export const DEFAULT_ATTENDANCE_RULES: AttendanceRules = { repeatTapSeconds: 60, forgottenAfterHours: 16 };

export interface PunchRecord {
  punch: Punch;
  at: Date;
  workDay: string;
}

export type TapOutcome = { kind: 'record'; punch: Punch; workDay: string } | { kind: 'repeat' } | { kind: 'not-checked-in' };

/**
 * Decides what one tap means. `last` is the person's latest entry. A break reader starts and ends breaks;
 * any other attendance reader checks people in and out. A second tap is only a repeat on the same kind of
 * reader: someone who checks in and walks straight to the canteen means both.
 */
export function interpretTap(last: PunchRecord | null, at: Date, reader: 'ATTENDANCE' | 'BREAK', rules: AttendanceRules, timeZone: string): TapOutcome {
  const sameKind = last && (last.punch === 'BREAK_START' || last.punch === 'BREAK_END') === (reader === 'BREAK');
  if (last && sameKind && Math.abs(at.getTime() - last.at.getTime()) < rules.repeatTapSeconds * 1000) return { kind: 'repeat' };
  const present = last && last.punch !== 'OUT' && at.getTime() - last.at.getTime() < rules.forgottenAfterHours * 3_600_000 ? last : null;
  if (reader === 'BREAK') {
    if (!present) return { kind: 'not-checked-in' };
    return { kind: 'record', punch: present.punch === 'BREAK_START' ? 'BREAK_END' : 'BREAK_START', workDay: present.workDay };
  }
  // A check-out belongs to the day the person came in, so night shifts stay in one piece.
  return present ? { kind: 'record', punch: 'OUT', workDay: present.workDay } : { kind: 'record', punch: 'IN', workDay: localDay(at, timeZone) };
}

export type DayStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'DAY_OFF' | 'WORKING' | 'NOT_CHECKED_OUT' | 'EXPECTED' | 'ON_LEAVE' | 'HOLIDAY';
/** Why someone isn't expected for all or half of a day they would normally work. */
export type TimeOff = 'ON_LEAVE' | 'HALF_LEAVE' | 'HOLIDAY';

export interface DaySummary {
  status: DayStatus;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  breakMinutes: number;
  lateMinutes: number;
  earlyMinutes: number;
  overtimeMinutes: number;
}

export function shiftTimes(shift: ShiftRules, day: string, timeZone: string) {
  const start = officeMoment(day, shift.start, timeZone);
  const end = officeMoment(shift.end <= shift.start ? addDays(day, 1) : day, shift.end, timeZone);
  return { start, end };
}

/** Works out one person's day. `punches` are that work day's entries after any approved corrections. */
export function summariseDay(day: string, punches: Pick<PunchRecord, 'punch' | 'at'>[], shift: ShiftRules | null, rules: AttendanceRules, timeZone: string, now: Date, off: TimeOff | null = null): DaySummary {
  const list = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  const half = off === 'HALF_LEAVE';
  const working = shift?.days.includes(weekday(day)) && (!off || half) ? shiftTimes(shift, day, timeZone) : null;
  const firstIn = list.find((p) => p.punch === 'IN')?.at ?? null;
  const empty = { firstIn: null, lastOut: null, workedMinutes: 0, breakMinutes: 0, lateMinutes: 0, earlyMinutes: 0, overtimeMinutes: 0 };
  if (!firstIn) {
    if (!working) return { status: off && !half ? off : 'DAY_OFF', ...empty };
    return { status: now < working.end ? 'EXPECTED' : 'ABSENT', ...empty };
  }

  let gross = 0;
  let breaks = 0;
  let since: Date | null = null;
  let breakSince: Date | null = null;
  let lastOut: Date | null = null;
  const endBreak = (at: Date) => {
    if (breakSince) breaks += at.getTime() - breakSince.getTime();
    breakSince = null;
  };
  for (const { punch, at } of list) {
    if (punch === 'IN') since ??= at;
    else if (!since) continue;
    else if (punch === 'BREAK_START') breakSince ??= at;
    else if (punch === 'BREAK_END') endBreak(at);
    else {
      endBreak(at);
      gross += at.getTime() - since.getTime();
      since = null;
      lastOut = at;
    }
  }
  const stillIn: Date | null = since;
  const minutes = (ms: number) => Math.floor(ms / 60_000);
  // Nobody records a break they were given but didn't tap for, so the shift's own break is taken off a long day.
  const breakMinutes = breaks ? minutes(breaks) : shift && minutes(gross) >= 360 ? shift.breakMinutes : 0;
  const workedMinutes = Math.max(0, minutes(gross) - breakMinutes);

  // With half a day off, nobody has said which half, so coming late or leaving early means nothing.
  const late = working && !half ? minutesBetween(working.start, firstIn) : 0;
  const lateMinutes = shift && late > shift.lateAfterMinutes ? late : 0;
  let earlyMinutes = 0;
  let overtimeMinutes = 0;
  if (!stillIn && lastOut && shift) {
    const early = working && !half ? minutesBetween(lastOut, working.end) : 0;
    if (early > shift.earlyBeforeMinutes) earlyMinutes = early;
    const planned = working ? (minutesBetween(working.start, working.end) - shift.breakMinutes) / (half ? 2 : 1) : 0;
    const extra = workedMinutes - planned;
    if (extra > 0 && extra >= shift.overtimeAfterMinutes) overtimeMinutes = extra;
  }
  const status: DayStatus = stillIn
    ? now.getTime() - (stillIn as Date).getTime() >= rules.forgottenAfterHours * 3_600_000 ? 'NOT_CHECKED_OUT' : 'WORKING'
    : lateMinutes ? 'LATE' : 'PRESENT';
  return { status, firstIn, lastOut: stillIn ? null : lastOut, workedMinutes, breakMinutes, lateMinutes, earlyMinutes, overtimeMinutes };
}
