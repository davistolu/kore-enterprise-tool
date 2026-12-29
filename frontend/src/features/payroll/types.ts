import type { Approval } from '@/components/shared/approval-trail';
import type { RecordStatus, Ref } from '@/types/api';

export interface PayLine { kind: 'EARNING' | 'DEDUCTION'; name: string; amount: number }
export interface Run { id: string; name: string; year: number; month: number; status: string; people: number; gross: number; deductions: number; net: number; createdBy: string; paidOn: string | null }
export interface RunRecord extends Run { calculatedAt: string | null; paidBy: string | null; problems: { stop: boolean; employeeId: string | null; name: string | null; text: string }[]; parts: PayLine[]; extras: (PayLine & { id: string; byName: string; employee: Ref })[]; approvals: Approval[]; canEdit: boolean; canPay: boolean }
export interface Payslip { id: string; employeeId: string; name: string; staffNumber: string; department: string; position: string | null; basic: number; gross: number; deductions: number; net: number; lines: PayLine[] }
export interface Component { id: string; name: string; code: string; kind: 'EARNING' | 'DEDUCTION'; calculation: 'FIXED' | 'PERCENT_OF_BASIC'; usual: number; forEveryone: boolean; status: RecordStatus }
export interface SalaryRow { id: string; firstName: string; lastName: string; staffNumber: string; department: { id: string; name: string }; basic: number | null; effectiveFrom: string | null; hasBank: boolean }
export interface SalaryRecord { employee: { id: string; firstName: string; lastName: string }; history: { id: string; basic: number; effectiveFrom: string; bankName: string | null; bankAccount: string | null; accountName: string | null; reason: string | null; byName: string; createdAt: string; items: { componentId: string; name: string; kind: string; calculation: string; amount: number }[] }[] }
