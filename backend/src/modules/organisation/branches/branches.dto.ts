import { PartialType } from '@nestjs/swagger';
import { Code, Flag, Id, Text } from '../../../common/validation/fields';
import { StructureQueryDto } from '../structure';

export class BranchQueryDto extends StructureQueryDto {
  @Id({ optional: true }) companyId?: string | null;
}

export class CreateBranchDto {
  @Text({ max: 120 }) name: string;
  @Code() code: string;
  @Id() companyId: string;
  @Text({ optional: true, max: 250 }) address?: string | null;
  @Text({ optional: true, max: 80 }) city?: string | null;
  @Text({ optional: true, max: 80 }) state?: string | null;
  @Text({ max: 80 }) country: string;
  @Text({ optional: true, max: 30 }) phone?: string | null;
  @Flag({ optional: true }) isHeadOffice?: boolean;
}

export class UpdateBranchDto extends PartialType(CreateBranchDto) {}
