import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Flag, Id, Money, Text } from '../../common/validation/fields';
import { ApprovalKind, ApproverKind } from '../../generated/prisma/client';

export class ApprovalsQueryDto extends ListQueryDto {
  /** Only what the person asking can answer now. */
  @Flag({ optional: true }) mine?: boolean;
  @Choice(ApprovalKind, { optional: true }) kind?: ApprovalKind | null;
}
export class DecideDto {
  @Choice({ APPROVED: 'APPROVED', REJECTED: 'REJECTED' }) decision: 'APPROVED' | 'REJECTED';
  @Text({ optional: true, max: 500 }) note?: string | null;
}
export class RuleStepDto {
  @Choice(ApproverKind) approver: ApproverKind;
  @Id({ optional: true }) roleId?: string | null;
}
export class CreateApprovalRuleDto {
  @Choice(ApprovalKind) kind: ApprovalKind;
  @Text({ max: 120 }) name: string;
  @Money({ optional: true, min: 0 }) minAmount?: number | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Id({ optional: true }) categoryId?: string | null;
  @Id({ optional: true }) requesterRoleId?: string | null;
  @ApiProperty({ type: [RuleStepDto] })
  @IsArray({ message: 'Add at least one step.' })
  @ArrayMinSize(1, { message: 'Add at least one step.' })
  @ArrayMaxSize(6, { message: 'Use 6 steps or fewer.' })
  @ValidateNested({ each: true })
  @Type(() => RuleStepDto)
  steps: RuleStepDto[];
}
export class UpdateApprovalRuleDto extends PartialType(CreateApprovalRuleDto) {}
