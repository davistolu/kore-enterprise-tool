import type { Approval } from '@/components/shared/approval-trail';
import type { RecordStatus, Ref } from '@/types/api';

export interface Expense { id: string; number: string; kind: 'REIMBURSEMENT' | 'PAYMENT'; title: string; amount: number; spentOn: string; category: Ref; department: Ref; project: Ref | null; vendor: Ref | null; purchaseOrder: { id: string; number: string } | null; status: string; requestedBy: string; paidOn: string | null; payReference: string | null; createdAt: string }
export interface ExpenseRecord extends Expense { description: string | null; payMethod: string | null; paidBy: string | null; approvals: Approval[]; budget: { year: number; amount: number; used: number; left: number } | null; canCancel: boolean; canPay: boolean }
export interface Totals { waiting: { amount: number; count: number }; approved: { amount: number; count: number }; paid: { amount: number; count: number }; rejected: { amount: number; count: number } }
export interface Budget { id: string; year: number; department: Ref; category: Ref | null; amount: number; note: string | null; paid: number; approved: number; waiting: number; left: number }
export interface Named { id: string; name: string; code: string; description: string | null; status: RecordStatus }
export interface Regular { id: string; name: string; amount: number; every: string; nextOn: string; category: Ref; department: Ref; vendor: Ref | null; status: RecordStatus }
export interface PettyBox { id: string; name: string; branch: Ref; keeper: string; status: RecordStatus }
