import type { Approval } from '@/components/shared/approval-trail';
import type { ShownLine } from '@/components/shared/line-items';
import type { RecordStatus, Ref } from '@/types/api';

export interface Request { id: string; number: string; title: string; department: Ref; neededBy: string | null; estimate: number; status: string; requestedBy: string; items: number; createdAt: string }
export interface Quotation { id: string; vendor: Ref; amount: number; validUntil: string | null; note: string | null; chosen: boolean; byName: string }
export interface RequestRecord extends Request { reason: string | null; lines: ShownLine[]; approvals: Approval[]; orders: { id: string; number: string; status: string; total: number; vendor: Ref }[]; quotations: Quotation[]; canCancel: boolean; canQuote: boolean; canOrder: boolean }
export interface Order { id: string; number: string; vendor: Ref; request: { id: string; number: string; title: string } | null; department: Ref; total: number; expectedOn: string | null; status: string; createdBy: string; createdAt: string; billed: number; paid: number }
export interface OrderRecord extends Order { terms: string | null; lines: (ShownLine & { received: number })[]; deliveries: { id: string; receivedOn: string; note: string | null; byName: string; lines: { lineId?: string; name?: string; quantity: number }[] }[]; bills: { id: string; number: string; title: string; amount: number; status: string }[]; canReceive: boolean; canBill: boolean; canCancel: boolean }
export interface Vendor { id: string; name: string; code: string; supplies: string | null; contactName: string | null; email: string | null; phone: string | null; address: string | null; taxNumber: string | null; bankName: string | null; bankAccount: string | null; status: RecordStatus }
