import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AnyUser, Public } from '../../common/decorators/access.decorators';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { AuthService } from './auth.service';
import { ChangePasswordDto, CodeDto, ConfirmPasswordDto, ForgotPasswordDto, LinkDto, ProfileDto, SetPasswordDto, SignInDto } from './dto/auth.dto';

/** Ten tries a minute from one address, on top of the per-account lock. */
const Slow = () => Throttle({ default: { limit: 10, ttl: 60_000 } });

@ApiTags('Sign-in')
@Controller('auth')
@AnyUser()
export class AuthController {
  constructor(private readonly auth: AuthService, @Inject(ENV) private readonly env: Env) {}

  /** Whether this server can send email. Without it, people ask an administrator for a password link. */
  @Get('options')
  @Public()
  options() {
    return { email: Boolean(this.env.SMTP_URL) };
  }

  @Post('sign-in')
  @HttpCode(200)
  @Public()
  @Slow()
  signIn(@Body() dto: SignInDto, @Res({ passthrough: true }) res: Response) {
    return this.auth.signIn(dto, res);
  }

  @Post('sign-in/code')
  @HttpCode(204)
  @Public()
  @Slow()
  verifyCode(@Req() req: Request, @Body() dto: CodeDto, @Res({ passthrough: true }) res: Response) {
    return this.auth.verifyCode(req, dto.code, res);
  }

  @Post('sign-out')
  @HttpCode(204)
  signOut(@Res({ passthrough: true }) res: Response) {
    return this.auth.signOut(res);
  }

  @Post('forgot-password')
  @HttpCode(204)
  @Public()
  @Slow()
  forgot(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto.email);
  }

  @Post('reset-password/check')
  @HttpCode(200)
  @Public()
  @Slow()
  checkReset(@Body() dto: LinkDto) {
    return this.auth.checkLink('PASSWORD_RESET', dto.token);
  }

  @Post('reset-password')
  @HttpCode(204)
  @Public()
  @Slow()
  reset(@Body() dto: SetPasswordDto) {
    return this.auth.setPasswordFromLink('PASSWORD_RESET', dto);
  }

  @Post('activate/check')
  @HttpCode(200)
  @Public()
  @Slow()
  checkActivation(@Body() dto: LinkDto) {
    return this.auth.checkLink('ACTIVATION', dto.token);
  }

  @Post('activate')
  @HttpCode(204)
  @Public()
  @Slow()
  activate(@Body() dto: SetPasswordDto) {
    return this.auth.setPasswordFromLink('ACTIVATION', dto);
  }

  @Get('me')
  me() {
    return this.auth.me();
  }

  @Patch('me')
  @HttpCode(204)
  updateMe(@Body() dto: ProfileDto) {
    return this.auth.updateProfile(dto);
  }

  @Post('change-password')
  @HttpCode(204)
  @Slow()
  changePassword(@Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(dto);
  }

  @Get('sessions')
  sessions() {
    return this.auth.listSessions();
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  endSession(@Param('id', ParseUUIDPipe) id: string) {
    return this.auth.endSession(id);
  }

  @Post('two-step/setup')
  @HttpCode(200)
  setupMfa() {
    return this.auth.startMfaSetup();
  }

  @Post('two-step/enable')
  @HttpCode(204)
  @Slow()
  enableMfa(@Body() dto: CodeDto) {
    return this.auth.enableMfa(dto.code);
  }

  @Post('two-step/disable')
  @HttpCode(204)
  @Slow()
  disableMfa(@Body() dto: ConfirmPasswordDto) {
    return this.auth.disableMfa(dto.password);
  }
}
