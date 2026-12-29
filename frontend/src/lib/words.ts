import type { Tone } from '@kore/ui/components/ui/display';

type Words = Record<string, { label: string; tone: Tone }>;
export const EXPENSE_STATUS: Words = { WAITING: { label: 'Waiting', tone: 'warning' }, APPROVED: { label: 'To be paid', tone: 'info' }, PAID: { label: 'Paid', tone: 'success' }, REJECTED: { label: 'Turned down', tone: 'danger' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' } };
export const EXPENSE_KIND = { REIMBURSEMENT: 'Pay a person back', PAYMENT: 'Company payment' };
export const REQUEST_STATUS: Words = { WAITING: { label: 'Waiting', tone: 'warning' }, APPROVED: { label: 'Approved, not ordered', tone: 'info' }, ORDERED: { label: 'Ordered', tone: 'success' }, REJECTED: { label: 'Turned down', tone: 'danger' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' } };
export const ORDER_STATUS: Words = { SENT: { label: 'Waiting for delivery', tone: 'warning' }, PART_RECEIVED: { label: 'Partly delivered', tone: 'info' }, RECEIVED: { label: 'Delivered', tone: 'success' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' } };
export const PAYROLL_STATUS: Words = { DRAFT: { label: 'Being prepared', tone: 'neutral' }, WAITING: { label: 'Waiting for approval', tone: 'warning' }, APPROVED: { label: 'Approved, not paid', tone: 'info' }, PAID: { label: 'Paid', tone: 'success' } };
export const EVERY = { WEEK: 'Every week', MONTH: 'Every month', QUARTER: 'Every three months', YEAR: 'Every year' };
export const PAY_METHODS = ['Bank transfer', 'Cash', 'Card', 'Cheque', 'Petty cash'];
