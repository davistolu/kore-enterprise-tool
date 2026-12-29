import { ListQueryDto } from '../../common/pagination';
import { Choice, Code, Day, Flag, Id, Money, Text, Whole } from '../../common/validation/fields';
import { Every, ExpenseKind, ExpenseStatus } from '../../generated/prisma/client';

export class ExpenseQueryDto extends ListQueryDto {
  @Choice(ExpenseStatus, { optional: true }) status?: ExpenseStatus | null;
  @Choice(ExpenseKind, { optional: true }) kind?: ExpenseKind | null;
  @Id({ optional: true }) categoryId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Id({ optional: true }) projectId?: string | null;
  @Id({ optional: true }) vendorId?: string | null;
  @Day({ optional: true }) from?: string | null;
  @Day({ optional: true }) to?: string | null;
  @Flag({ optional: true }) mine?: boolean;
}
export class ExpenseDto {
  @Choice(ExpenseKind) kind: ExpenseKind;
  @Text({ max: 120 }) title: string;
  @Text({ optional: true, max: 1000 }) description?: string | null;
  @Money({ min: 1 }) amount: number;
  @Day() spentOn: string;
  @Id() categoryId: string;
  @Id() departmentId: string;
  @Id({ optional: true }) projectId?: string | null;
  @Id({ optional: true }) vendorId?: string | null;
}
export class PayDto {
  @Day() paidOn: string;
  @Choice({ TRANSFER: 'Bank transfer', CASH: 'Cash', CARD: 'Card', CHEQUE: 'Cheque', PETTY: 'Petty cash' }) method: string;
  @Text({ optional: true, max: 80 }) reference?: string | null;
  /** Needed when paid from petty cash. */
  @Id({ optional: true }) boxId?: string | null;
}
export class CancelDto {
  @Text({ min: 3, max: 300 }) reason: string;
}
export class NamedDto {
  @Text({ max: 80 }) name: string;
  @Code() code: string;
  @Text({ optional: true, max: 300 }) description?: string | null;
}
export class BudgetDto {
  @Id() departmentId: string;
  @Id({ optional: true }) categoryId?: string | null;
  @Whole({ min: 2000, max: 2100 }) year: number;
  @Money({ min: 0 }) amount: number;
  @Text({ optional: true, max: 300 }) note?: string | null;
}
export class BudgetQueryDto {
  @Whole({ min: 2000, max: 2100, optional: true }) year?: number | null;
}
export class RecurringDto {
  @Text({ max: 120 }) name: string;
  @Money({ min: 1 }) amount: number;
  @Choice(Every) every: Every;
  @Day() nextOn: string;
  @Id() categoryId: string;
  @Id() departmentId: string;
  @Id({ optional: true }) vendorId?: string | null;
}
export class PettyBoxDto {
  @Text({ max: 80 }) name: string;
  @Id() branchId: string;
  @Text({ max: 80, description: 'Who looks after it.' }) keeper: string;
}
export class PettyEntryDto {
  @Choice({ IN: 'IN', OUT: 'OUT' }) way: 'IN' | 'OUT';
  @Money({ min: 1 }) amount: number;
  @Text({ min: 3, max: 200 }) text: string;
}
