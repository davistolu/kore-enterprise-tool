import type { Tone } from '@kore/ui/components/ui/display';
import type { Ref } from '@/types/api';

export type PrintStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export const PRINT_STATUS: Record<PrintStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting', tone: 'warning' }, PROCESSING: { label: 'Printing', tone: 'info' }, COMPLETED: { label: 'Printed', tone: 'success' }, FAILED: { label: 'Didn’t print', tone: 'danger' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
export interface IdCard {
  id: string;
  name: string;
  staffNumber: string;
  position: string | null;
  department: string;
  status: 'ACTIVE' | 'CANCELLED';
  statusReason: string | null;
  validUntil: string;
  expired: boolean;
  issuedBy: string;
  createdAt: string;
  checkUrl: string;
  phonesCanOpen: boolean;
  changed: string[];
  lastPrint: { id: string; status: PrintStatus; detail: string | null; simulated: boolean; createdAt: string; finishedAt: string | null } | null;
  employee: { id: string; firstName: string; lastName: string; photoAt: string | null; branch: Ref };
}
export const idCardState = (c: IdCard): { label: string; tone: Tone } => (c.status === 'CANCELLED' ? { label: 'Cancelled', tone: 'neutral' } : c.expired ? { label: 'Expired', tone: 'danger' } : { label: 'Good', tone: 'success' });
export interface PrintJob {
  id: string;
  status: PrintStatus;
  detail: string | null;
  copies: number;
  simulated: boolean;
  requestedBy: string;
  createdAt: string;
  finishedAt: string | null;
  idCard: { id: string; name: string; staffNumber: string; employeeId: string; status: 'ACTIVE' | 'CANCELLED' };
  device: { id: string; name: string; server: { id: string; name: string; branch: Ref } };
}
export interface Printer { id: string; name: string; branch: Ref; state: 'READY' | 'BUSY' | 'OFFLINE' | 'ERROR'; simulated: boolean }
