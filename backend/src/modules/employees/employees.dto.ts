import { OmitType, PartialType } from '@nestjs/swagger';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Day, Email, Id, Text } from '../../common/validation/fields';
import { EmployeeStatus, EmploymentType } from '../../generated/prisma/client';

export class EmployeeQueryDto extends ListQueryDto {
  @Choice(EmployeeStatus, { optional: true }) status?: EmployeeStatus | null;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Choice({ yes: 'yes', no: 'no' }, { optional: true, description: 'Whether they have a working staff card.' }) card?: 'yes' | 'no' | null;
}

export class CreateEmployeeDto {
  @Text({ max: 80 }) firstName: string;
  @Text({ optional: true, max: 80 }) middleName?: string | null;
  @Text({ max: 80 }) lastName: string;
  @Email({ optional: true }) workEmail?: string | null;
  @Text({ optional: true, max: 30 }) workPhone?: string | null;
  @Choice(EmploymentType) employmentType: EmploymentType;
  @Day() startDate: string;
  @Id() branchId: string;
  @Id() departmentId: string;
  @Id({ optional: true }) positionId?: string | null;
  @Id({ optional: true }) managerId?: string | null;
  @Id({ optional: true }) shiftId?: string | null;
  @Id({ optional: true, description: 'Links the person to their sign-in account.' }) userId?: string | null;
}

export class UpdateEmployeeDto extends PartialType(OmitType(CreateEmployeeDto, [])) {}

export class PrivateDetailsDto {
  @Email({ optional: true }) personalEmail?: string | null;
  @Text({ optional: true, max: 30 }) personalPhone?: string | null;
  @Day({ optional: true }) dateOfBirth?: string | null;
  @Text({ optional: true, max: 250 }) address?: string | null;
  @Text({ optional: true, max: 120 }) nextOfKinName?: string | null;
  @Text({ optional: true, max: 30 }) nextOfKinPhone?: string | null;
  @Text({ optional: true, max: 40 }) nextOfKinRelation?: string | null;
}

export class StatusChangeDto {
  @Choice(EmployeeStatus) to: EmployeeStatus;
  @Text({ min: 3, max: 300, optional: true }) reason?: string | null;
  @Day() effectiveOn: string;
}
