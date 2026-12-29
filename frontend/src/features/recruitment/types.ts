import type { Tone } from '@kore/ui/components/ui/display';
import type { Approval } from '@/components/shared/approval-trail';
import type { Ref } from '@/types/api';

type Words = Record<string, { label: string; tone: Tone }>;
export const VACANCY_STATUS: Words = { DRAFT: { label: 'Draft', tone: 'neutral' }, WAITING: { label: 'Waiting for approval', tone: 'warning' }, OPEN: { label: 'Open', tone: 'success' }, ON_HOLD: { label: 'On hold', tone: 'info' }, CLOSED: { label: 'Closed', tone: 'neutral' } };
export const APPLICATION_STATUS: Words = { ACTIVE: { label: 'In progress', tone: 'info' }, HIRED: { label: 'Hired', tone: 'success' }, REJECTED: { label: 'Turned down', tone: 'danger' }, WITHDRAWN: { label: 'Withdrew', tone: 'neutral' } };
export const OFFER_STATUS: Words = { WAITING: { label: 'Waiting for approval', tone: 'warning' }, APPROVED: { label: 'Approved, not sent', tone: 'info' }, SENT: { label: 'Sent', tone: 'info' }, ACCEPTED: { label: 'Accepted', tone: 'success' }, DECLINED: { label: 'Declined', tone: 'danger' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' } };

export interface Stage { id: string; name: string; kind: string }
export interface Vacancy {
  id: string; number: string; title: string; branch: Ref; department: Ref; position: { id: string; title: string } | null; employmentType: string; openings: number; closesOn: string | null; status: string; openedAt: string | null; createdBy: string; applicants: number; hired: number;
  /** Only for people who may see pay. */
  salaryFrom?: number | null; salaryTo?: number | null;
}
export interface VacancyRecord extends Vacancy { description: string; requirements: string | null; approvals: Approval[]; stages: (Stage & { count: number })[] }
export interface Application {
  id: string; applicant: { id: string; firstName: string; lastName: string; email: string; city: string | null; source: string | null }; vacancy: { id: string; number: string; title: string }; stage: Stage; status: string; createdAt: string; updatedAt: string;
}
export interface Interview { id: string; title: string; at: string; minutes: number; place: string; status: 'PLANNED' | 'DONE' | 'CANCELLED'; needsMe: boolean; panel: { id: string; name: string; given: boolean; score?: number; hire?: boolean; strengths?: string | null; concerns?: string | null }[] }
export interface Offer { id: string; salary: number; startDate: string; replyBy: string; terms: string | null; status: string; byName: string; createdAt: string }
export interface ApplicationRecord extends Application {
  phone: string | null; summary: string | null; closedReason: string | null; employeeId: string | null; vacancyStatus: string; expectedSalary?: number | null; stages: Stage[]; others: Application[]; interviews: Interview[];
  assessments: { id: string; name: string; score: number; outOf: number; note: string | null; byName: string; createdAt: string }[]; events: { id: string; kind: string; text: string; detail: string | null; byName: string; createdAt: string }[]; offers?: Offer[]; offerApprovals?: Approval[];
}
export const SOURCES = ['Referral', 'Job board', 'LinkedIn', 'Walk-in', 'Agency', 'Company website', 'Other'];
