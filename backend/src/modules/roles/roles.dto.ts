import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, ValidateNested } from 'class-validator';
import { Choice, Text } from '../../common/validation/fields';
import { AccessScope } from '../../generated/prisma/client';
import { PERMISSION_KEYS, type PermissionKey } from './permission-catalogue';

export class GrantDto {
  @ApiProperty({ enum: PERMISSION_KEYS })
  @IsIn(PERMISSION_KEYS, { message: 'That permission does not exist.' })
  key: PermissionKey;

  @Choice(AccessScope)
  scope: AccessScope;
}

export class CreateRoleDto {
  @Text({ min: 2, max: 60 })
  name: string;

  @Text({ optional: true, max: 300 })
  description?: string | null;

  @ApiProperty({ type: [GrantDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => GrantDto)
  permissions: GrantDto[];
}

export class UpdateRoleDto extends PartialType(CreateRoleDto) {}
