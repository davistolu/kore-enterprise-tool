import { PartialType } from '@nestjs/swagger';
import { Choice, Code, Flag, Id, Text } from '../../../common/validation/fields';
import { LocationKind } from '../../../generated/prisma/client';
import { StructureQueryDto } from '../structure';

export class LocationQueryDto extends StructureQueryDto {
  @Id({ optional: true }) branchId?: string | null;
  @Choice(LocationKind, { optional: true }) kind?: LocationKind | null;
}

export class CreateLocationDto {
  @Text({ max: 120 }) name: string;
  @Code() code: string;
  @Id() branchId: string;
  @Id({ optional: true, description: 'The place this one is inside, such as a floor.' }) parentId?: string | null;
  @Choice(LocationKind) kind: LocationKind;
  @Flag({ optional: true, description: 'Needs special permission to enter.' }) isRestricted?: boolean;
  @Text({ optional: true, max: 300 }) description?: string | null;
}

export class UpdateLocationDto extends PartialType(CreateLocationDto) {}
