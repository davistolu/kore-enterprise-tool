import { PartialType } from '@nestjs/swagger';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Code, Day, Decimal, Flag, Id, Text, Whole } from '../../common/validation/fields';
import { LeaveStatus } from '../../generated/prisma/client';
import { StructureQueryDto } from '../organisation/structure';

export class LeaveQueryDto extends ListQueryDto {
  @Choice(LeaveStatus, { optional: true }) status?: LeaveStatus | null;
  @Id({ optional: true }) typeId?: string | null;
  @Id({ optional: true }) employeeId?: string | null;
  @Id({ optional: true }) branchId?: string | null;
  @Day({ optional: true }) from?: string | null;
  @Day({ optional: true }) to?: string | null;
  /** Only requests the person asking is able to decide. */
  @Flag({ optional: true }) mine?: boolean;
}
export class LeaveDatesDto {
  @Id() employeeId: string;
  @Id() typeId: string;
  @Day() from: string;
  @Day() to: string;
  @Flag({ optional: true, description: 'Half of one day.' }) halfDay?: boolean;
}
export class LeaveRequestDto extends LeaveDatesDto {
  @Text({ optional: true, max: 300 }) reason?: string | null;
}
export class LeaveDecisionDto {
  @Choice({ APPROVED: 'APPROVED', REJECTED: 'REJECTED' }) decision: 'APPROVED' | 'REJECTED';
  @Text({ optional: true, max: 300 }) note?: string | null;
}
export class CancelLeaveDto {
  @Text({ optional: true, max: 300 }) reason?: string | null;
}
export class YearDto {
  @Whole({ min: 2000, max: 2100, optional: true }) year?: number | null;
}
export class AwayQueryDto {
  @Day() from: string;
  @Day() to: string;
  @Id({ optional: true }) branchId?: string | null;
}
export class AdjustDto {
  @Id() typeId: string;
  @Whole({ min: 2000, max: 2100 }) year: number;
  @Decimal({ min: -366, max: 366 }) days: number;
  @Text({ min: 3, max: 300 }) reason: string;
}

export class LeaveTypeQueryDto extends StructureQueryDto {}
export class CreateLeaveTypeDto {
  @Text({ max: 80 }) name: string;
  @Code() code: string;
  @Text({ optional: true, max: 300 }) description?: string | null;
  @Decimal({ min: 0.5, max: 366, optional: true }) daysPerYear?: number | null;
  @Decimal({ min: 0, max: 366 }) carryOverDays: number;
  @Flag() paid: boolean;
  @Whole({ max: 180 }) noticeDays: number;
}
export class UpdateLeaveTypeDto extends PartialType(CreateLeaveTypeDto) {}
export class HolidayDto {
  @Day() day: string;
  @Text({ max: 80 }) name: string;
  @Id({ optional: true }) branchId?: string | null;
}
