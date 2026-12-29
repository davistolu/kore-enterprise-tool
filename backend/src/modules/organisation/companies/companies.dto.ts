import { PartialType } from '@nestjs/swagger';
import { Choice, Code, Id, Text } from '../../../common/validation/fields';
import { CompanyKind } from '../../../generated/prisma/client';
import { StructureQueryDto } from '../structure';

export class CompanyQueryDto extends StructureQueryDto {}

export class CreateCompanyDto {
  @Text({ max: 120 }) name: string;
  @Code() code: string;
  @Choice(CompanyKind) kind: CompanyKind;
  @Id({ optional: true, description: 'The company that owns this one.' }) parentId?: string | null;
  @Text({ optional: true, max: 60 }) registrationNumber?: string | null;
  @Text({ optional: true, max: 60 }) taxNumber?: string | null;
}

export class UpdateCompanyDto extends PartialType(CreateCompanyDto) {}
