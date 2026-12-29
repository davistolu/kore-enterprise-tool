import { PartialType } from '@nestjs/swagger';
import { Code, Id, Text } from '../../../common/validation/fields';
import { StructureQueryDto } from '../structure';

export class PositionQueryDto extends StructureQueryDto {
  @Id({ optional: true }) departmentId?: string | null;
}

export class CreatePositionDto {
  @Text({ max: 120 }) title: string;
  @Code() code: string;
  @Id() departmentId: string;
  @Text({ optional: true, max: 40 }) grade?: string | null;
  @Text({ optional: true, max: 1000 }) description?: string | null;
}

export class UpdatePositionDto extends PartialType(CreatePositionDto) {}
