import type { Tone } from '@kore/ui/components/ui/display';
import type { Ref } from '@/types/api';

export type EmployeeStatus = 'ONBOARDING' | 'ACTIVE' | 'SUSPENDED' | 'LEFT';
export const EMPLOYEE_STATUS: Record<EmployeeStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Working', tone: 'success' }, ONBOARDING: { label: 'Starting soon', tone: 'info' }, SUSPENDED: { label: 'Suspended', tone: 'warning' }, LEFT: { label: 'Left', tone: 'neutral' },
};
export const EMPLOYMENT_TYPES = { FULL_TIME: 'Full time', PART_TIME: 'Part time', CONTRACT: 'Contract', INTERN: 'Intern', TEMPORARY: 'Temporary' } as const;

interface Name { id: string; firstName: string; lastName: string }
export interface Employee extends Name {
  staffNumber: string;
  middleName: string | null;
  workEmail: string | null;
  workPhone: string | null;
  status: EmployeeStatus;
  employmentType: keyof typeof EMPLOYMENT_TYPES;
  startDate: string;
  endDate: string | null;
  branch: Ref;
  department: Ref;
  position: { id: string; title: string } | null;
  manager: Name | null;
  shift: Ref | null;
  user: { id: string; email: string; status: string } | null;
  photoAt: string | null;
  profileDoneAt: string | null;
  profileLinks: { expiresAt: string }[];
  cards: { id: string; status: 'ACTIVE' | 'SUSPENDED'; technology: string }[];
}
export interface EmployeeRecord extends Employee {
  nextStatuses: EmployeeStatus[];
}
export interface PrivateDetails {
  personalEmail: string | null;
  personalPhone: string | null;
  dateOfBirth: string | null;
  address: string | null;
  nextOfKinName: string | null;
  nextOfKinPhone: string | null;
  nextOfKinRelation: string | null;
}
export interface StatusChange {
  id: string;
  from: EmployeeStatus | null;
  to: EmployeeStatus;
  reason: string | null;
  effectiveOn: string;
  byName: string;
  createdAt: string;
}
