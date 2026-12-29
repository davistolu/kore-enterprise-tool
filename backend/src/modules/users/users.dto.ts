import { OmitType, PartialType } from '@nestjs/swagger';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Email, Id, Ids, Text } from '../../common/validation/fields';
import { UserStatus } from '../../generated/prisma/client';

export class UserQueryDto extends ListQueryDto {
  @Choice(UserStatus, { optional: true }) status?: UserStatus | null;
  @Id({ optional: true }) roleId?: string | null;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
}

export class CreateUserDto {
  @Email() email: string;
  @Text({ max: 80 }) firstName: string;
  @Text({ max: 80 }) lastName: string;
  @Text({ optional: true, max: 30 }) phone?: string | null;
  @Id({ optional: true }) branchId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Ids({ max: 20 }) roleIds: string[];
}

export class UpdateUserDto extends PartialType(OmitType(CreateUserDto, ['roleIds'])) {}

export class SetRolesDto {
  @Ids({ max: 20 }) roleIds: string[];
}

export class ReasonDto {
  @Text({ min: 3, max: 300, description: 'Kept in the audit log.' }) reason: string;
}
