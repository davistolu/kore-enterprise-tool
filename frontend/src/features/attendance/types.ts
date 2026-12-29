import type { DayStatus, Punch } from '@kore/contracts';
import type { Tone } from '@kore/ui/components/ui/display';
import type { Ref } from '@/types/api';

export const DAY_STATUS: Record<DayStatus, { label: string; tone: Tone }> = {
  WORKING: { label: 'At work', tone: 'success' }, PRESENT: { label: 'Present', tone: 'success' }, LATE: { label: 'Late', tone: 'warning' }, ABSENT: { label: 'Absent', tone: 'danger' },
  NOT_CHECKED_OUT: { label: 'No check-out', tone: 'warning' }, EXPECTED: { label: 'Expected', tone: 'neutral' }, DAY_OFF: { label: 'Day off', tone: 'neutral' }, ON_LEAVE: { label: 'On leave', tone: 'info' }, HOLIDAY: { label: 'Holiday', tone: 'neutral' },
};
export const PUNCH_LABEL: Record<Punch, string> = { IN: 'Checked in', OUT: 'Checked out', BREAK_START: 'Started a break', BREAK_END: 'Ended a break' };

export interface PersonRef { id: string; name: string; staffNumber: string; branch: Ref; department: Ref }
export interface DaySummary {
  day: string;
  status: DayStatus;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  breakMinutes: number;
  lateMinutes: number;
  earlyMinutes: number;
  overtimeMinutes: number;
  corrected: boolean;
  simulated: boolean;
}
export interface DayRow extends DaySummary {
  employee: PersonRef;
  shift: { name: string; start: string; end: string } | null;
}
export interface Entry { id: string; punch: Punch; at: string; workDay: string; method: string; device: string | null; byName: string | null; note: string | null; simulated: boolean; branch: { name: string } }
export interface Correction {
  id: string;
  workDay: string;
  entryId: string | null;
  punch: Punch | null;
  at: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedBy: string;
  requestedById: string;
  decidedBy: string | null;
  decisionNote: string | null;
  createdAt: string;
}
export const CORRECTION_STATUS: Record<Correction['status'], { label: string; tone: Tone }> = { PENDING: { label: 'Waiting', tone: 'warning' }, APPROVED: { label: 'Approved', tone: 'success' }, REJECTED: { label: 'Turned down', tone: 'neutral' } };
