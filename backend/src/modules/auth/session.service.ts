import type { IncomingMessage } from 'node:http';
import { Inject, Injectable } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { newToken, sha256 } from '../../common/utils/crypto';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { type Db, PrismaService } from '../../database/prisma.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { mergePermissions } from '../roles/access-scope';

/** A session that has only passed the password step lasts just long enough to type the code. */
const CODE_STEP_MS = 10 * 60_000;

@Injectable()
export class SessionService {
  /** The __Host- prefix makes browsers insist on HTTPS, no Domain and Path=/. It can't be used over plain http in development. */
  private readonly cookie: string;
  private readonly cookieOptions: CookieOptions;

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    @Inject(ENV) private readonly env: Env,
  ) {
    const secure = env.WEB_URL.startsWith('https://');
    this.cookie = secure ? '__Host-ke_session' : 'ke_session';
    this.cookieOptions = { httpOnly: true, secure, sameSite: 'strict', path: '/' };
  }

  /** Finds the signed-in person. Nothing is cached, so a revoked session or changed role applies at once. */
  async authenticate(req: IncomingMessage): Promise<Actor | null> {
    const s = await this.find(req);
    if (!s?.verified) return null;
    if (Date.now() - s.lastSeenAt.getTime() > 60_000) await this.prisma.session.updateMany({ where: { id: s.id, revokedAt: null }, data: { lastSeenAt: new Date() } });
    const { user } = s;
    const roles = user.roles.map((r) => r.role);
    return {
      userId: user.id,
      sessionId: s.id,
      organisationId: user.organisationId,
      name: `${user.firstName} ${user.lastName}`,
      email: user.email,
      branchId: user.branchId,
      departmentId: user.departmentId,
      isSuperAdmin: roles.some((r) => r.isLocked),
      permissions: mergePermissions(roles),
    };
  }

  /** The session waiting for a two-step code, if that is what this request carries. */
  async awaitingCode(req: IncomingMessage) {
    const s = await this.find(req);
    return s && !s.verified ? s : null;
  }

  async start(userId: string, verified: boolean, res: Response) {
    const token = newToken();
    const ctx = RequestContext.get();
    const maxAge = verified ? this.env.SESSION_MAX_HOURS * 3_600_000 : CODE_STEP_MS;
    const session = await this.prisma.session.create({
      data: { userId, verified, tokenHash: sha256(token), ip: ctx?.ip, userAgent: ctx?.userAgent, expiresAt: new Date(Date.now() + maxAge) },
      select: { id: true },
    });
    res.cookie(this.cookie, token, { ...this.cookieOptions, maxAge });
    return session.id;
  }

  async revoke(sessionId: string, reason: string) {
    await this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  }

  async revokeAll(tx: Db, userId: string, reason: string, exceptSessionId?: string) {
    await tx.session.updateMany({ where: { userId, revokedAt: null, id: { not: exceptSessionId } }, data: { revokedAt: new Date(), revokedReason: reason } });
    this.realtime.disconnectUser(userId);
  }

  clearCookie(res: Response) {
    res.clearCookie(this.cookie, this.cookieOptions);
  }

  isTrustedOrigin(origin: string | undefined) {
    return origin === new URL(this.env.WEB_URL).origin;
  }

  private async find(req: IncomingMessage) {
    const token = this.readCookie(req);
    if (!token) return null;
    const s = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { include: { roles: { select: { role: { select: { isLocked: true, permissions: { select: { permissionKey: true, scope: true } } } } } } } } },
    });
    const idleLimit = Date.now() - this.env.SESSION_IDLE_MINUTES * 60_000;
    if (!s || s.revokedAt || s.expiresAt.getTime() <= Date.now() || s.lastSeenAt.getTime() < idleLimit || s.user.status !== 'ACTIVE') return null;
    return s;
  }

  private readCookie(req: IncomingMessage): string | null {
    for (const part of req.headers.cookie?.split(';') ?? []) {
      const [name, ...rest] = part.trim().split('=');
      if (name === this.cookie) return rest.join('=') || null;
    }
    return null;
  }
}
