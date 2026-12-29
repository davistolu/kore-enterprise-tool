import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Code, Day, Flag, Id, Money, Text, Whole } from '../../common/validation/fields';
import { PayCalculation, PayKind } from '../../generated/prisma/client';

export class ComponentDto {
  @Text({ max: 60 }) name: string;
  @Code() code: string;
  @Choice(PayKind) kind: PayKind;
  @Choice(PayCalculation) calculation: PayCalculation;
  @Money({ description: 'Naira, or percent of basic pay.' }) usual: number;
  @Flag() forEveryone: boolean;
}
export class SalaryQueryDto extends ListQueryDto {
  @Id({ optional: true }) departmentId?: string | null;
  @Flag({ optional: true, description: 'Only people without a salary.' }) missing?: boolean;
}
export class SalaryItemDto {
  @Id() componentId: string;
  @Money() amount: number;
}
export class SalaryDto {
  @Money({ min: 1 }) basic: number;
  @Day() effectiveFrom: string;
  @Text({ optional: true, max: 80 }) bankName?: string | null;
  @Text({ optional: true, max: 40 }) bankAccount?: string | null;
  @Text({ optional: true, max: 120 }) accountName?: string | null;
  @Text({ optional: true, max: 300 }) reason?: string | null;
  @ApiProperty({ type: [SalaryItemDto], description: 'Parts of pay where this person has their own figure.' })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SalaryItemDto)
  items: SalaryItemDto[];
}
export class RunDto {
  @Whole({ min: 2020, max: 2100 }) year: number;
  @Whole({ min: 1, max: 12 }) month: number;
}
export class ExtraDto {
  @Id() employeeId: string;
  @Choice(PayKind) kind: PayKind;
  @Text({ max: 80 }) name: string;
  @Money({ min: 1 }) amount: number;
}
export class PaidDto {
  @Day() paidOn: string;
}
