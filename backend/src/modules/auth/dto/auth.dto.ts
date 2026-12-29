import { Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Email, Secret, Text } from '../../../common/validation/fields';

const SixDigits = () => (target: object, key: string) => {
  ApiProperty({ example: '123456' })(target, key);
  Matches(/^\d{6}$/, { message: 'Enter the 6-digit code.' })(target, key);
};

export class SignInDto {
  @Email() email: string;
  @Secret() password: string;
}
export class CodeDto {
  @SixDigits() code: string;
}
export class ForgotPasswordDto {
  @Email() email: string;
}
export class LinkDto {
  @Text({ max: 100 }) token: string;
}
export class SetPasswordDto extends LinkDto {
  @Secret() password: string;
}
export class ChangePasswordDto {
  @Secret() currentPassword: string;
  @Secret() newPassword: string;
}
export class ConfirmPasswordDto {
  @Secret() password: string;
}
export class ProfileDto {
  @Text({ max: 80 }) firstName: string;
  @Text({ max: 80 }) lastName: string;
  @Text({ optional: true, max: 30 }) phone?: string | null;
}
