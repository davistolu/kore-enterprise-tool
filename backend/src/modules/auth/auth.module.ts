import { Global, Module } from '@nestjs/common';
import { AccountEmails } from './account-emails';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';

@Global()
@Module({ controllers: [AuthController], providers: [AuthService, SessionService, AccountEmails], exports: [SessionService, AuthService, AccountEmails] })
export class AuthModule {}
