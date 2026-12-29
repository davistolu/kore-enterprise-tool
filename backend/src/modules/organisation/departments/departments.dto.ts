import { PartialType } from '@nestjs/swagger';
import { Code, Flag, Id, Text } from '../../../common/validation/fields';
import { StructureQueryDto } from '../structure';

export class DepartmentQueryDto extends StructureQueryDto {
  @Id({ optional: true }) companyId?: string | null;
  @Id({ optional: true }) branchId?: string | null;
  @Flag({ optional: true, description: 'Only departments that nobody leads.' }) withoutHead?: boolean;
}

export class CreateDepartmentDto {
  @Text({ max: 120 }) name: string;
  @Code() code: string;
  @Id() companyId: string;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true, description: 'The department this one reports to.' }) parentId?: string | null;
  @Id({ optional: true, description: 'Gets approval requests for this department.' }) headUserId?: string | null;
  @Text({ optional: true, max: 500 }) description?: string | null;
}

export class UpdateDepartmentDto extends PartialType(CreateDepartmentDto) {}
