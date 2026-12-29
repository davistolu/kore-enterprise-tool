import { format, parseISO } from 'date-fns';
import type { Tone } from '@kore/ui/components/ui/display';
import type { RecordStatus, Ref } from '@/types/api';

export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export const LEAVE_STATUS: Record<LeaveStatus, { label: string; tone: Tone }> = { PENDING: { label: 'Waiting', tone: 'warning' }, APPROVED: { label: 'Approved', tone: 'success' }, REJECTED: { label: 'Turned down', tone: 'danger' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' } };

export interface LeaveRequest {
  id: string;
  employee: { id: string; name: string; staffNumber: string; branch: Ref; department: Ref };
  type: { id: string; name: string; paid: boolean };
  from: string;
  to: string;
  halfDay: boolean;
  days: number;
  reason: string | null;
  status: LeaveStatus;
  requestedBy: string;
  createdAt: string;
  decidedBy: string | null;
  decisionNote: string | null;
  canDecide: boolean;
  canCancel: boolean;
}
export interface LeaveType { id: string; name: string; code: string; description: string | null; daysPerYear: number | null; carryOverDays: number; paid: boolean; noticeDays: number; status: RecordStatus }
export interface Holiday { id: string; day: string; name: string; branch: Ref | null }
export interface Balance { allowance: number; carriedOver: number; adjusted: number; used: number; pending: number; left: number }
export interface Balances {
  year: number;
  types: { id: string; name: string; paid: boolean; balance: Balance | null; used: number; pending: number }[];
  changes: { id: string; type: string; days: number; reason: string; byName: string; createdAt: string }[];
}
export interface Check { days: number; holidays: { day: string; name: string }[]; balances: { year: number; days: number; before: number; after: number }[]; problem: { field: string; message: string } | null }

export const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** "5 to 9 Jan 2027", without repeating what both dates share. */
export function span(from: string, to: string): string {
  const [a, b] = [parseISO(from), parseISO(to)];
  if (from === to) return format(a, 'd MMM yyyy');
  return `${format(a, from.slice(0, 7) === to.slice(0, 7) ? 'd' : from.slice(0, 4) === to.slice(0, 4) ? 'd MMM' : 'd MMM yyyy')} to ${format(b, 'd MMM yyyy')}`;
}
