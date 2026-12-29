import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { SessionService } from '../../modules/auth/session.service';
import { RequestContext } from '../context/request-context';
import { ACCESS_KEY, type AccessRule } from '../decorators/access.decorators';
import { forbidden, signedOut } from '../errors';

/** Signs the request in and checks its access rule. A route without a rule is refused, so forgetting one is safe. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (rule?.kind === 'public') return true;

    const actor = await this.sessions.authenticate(ctx.switchToHttp().getRequest<Request>());
    if (!actor) throw signedOut();
    RequestContext.setActor(actor);

    if (!rule) throw forbidden();
    if (rule.kind === 'any-user') return true;
    if (rule.anyOf.some((p) => actor.permissions.has(p))) return true;
    throw forbidden();
  }
}
