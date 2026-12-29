import { PartialType } from '@nestjs/swagger';
import { ArrayMinSize, ArrayUnique, IsArray, IsInt, Matches, Max, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Code, Day, Id, Moment, Text, Whole } from '../../common/validation/fields';
import { CorrectionStatus, Punch } from '../../generated/prisma/client';
import { StructureQueryDto } from '../organisation/structure';

export class DayQueryDto extends ListQueryDto {
  @Day() day: string;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
}
export class RangeQueryDto {
  @Day() from: string;
  @Day() to: string;
  @Id({ optional: true }) branchId?: string | null;
}
export class CorrectionDto {
  @Id() employeeId: string;
  @Day() workDay: string;
  @Id({ optional: true, description: 'An entry to leave out of the totals.' }) entryId?: string | null;
  @Choice(Punch, { optional: true }) punch?: Punch | null;
  @Moment({ optional: true }) at?: string | null;
  @Text({ min: 3, max: 300 }) reason: string;
}
export class CorrectionQueryDto extends ListQueryDto {
  @Choice(CorrectionStatus, { optional: true }) status?: CorrectionStatus | null;
}
export class DecisionDto {
  @Choice({ APPROVED: 'APPROVED', REJECTED: 'REJECTED' }) decision: 'APPROVED' | 'REJECTED';
  @Text({ optional: true, max: 300 }) note?: string | null;
}

const Clock = () => Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Enter a time such as 08:00.' });
export class ShiftQueryDto extends StructureQueryDto {}
export class CreateShiftDto {
  @Text({ max: 80 }) name: string;
  @Code() code: string;
  @ApiProperty({ example: '08:00' }) @Clock() start: string;
  @ApiProperty({ example: '17:00' }) @Clock() end: string;
  @Whole({ max: 240 }) breakMinutes: number;
  @ApiProperty({ type: [Number], description: '1 is Monday, 7 is Sunday.' })
  @IsArray() @ArrayMinSize(1, { message: 'Choose at least one day.' }) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true })
  days: number[];
  @Whole({ max: 240 }) lateAfterMinutes: number;
  @Whole({ max: 240 }) earlyBeforeMinutes: number;
  @Whole({ max: 240 }) overtimeAfterMinutes: number;
}
export class UpdateShiftDto extends PartialType(CreateShiftDto) {}
export class RulesDto {
  @Whole({ min: 5, max: 900 }) repeatTapSeconds: number;
  @Whole({ min: 8, max: 24 }) forgottenAfterHours: number;
}
