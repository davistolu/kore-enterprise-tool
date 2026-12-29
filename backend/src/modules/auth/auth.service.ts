import type { IncomingMessage } from 'node:http';
import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { RequestContext } from '../../common/context/request-context';
import { AppError, invalid, notFound, signedOut } from '../../common/errors';
import { base32, decrypt, encrypt, matchTotp, sha256 } from '../../common/utils/crypto';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { User, UserTokenKind } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import type { ChangePasswordDto, ProfileDto, SetPasswordDto, SignInDto } from './dto/auth.dto';
import { assertGoodPassword, checkPassword, hashPassword } from './password';
import { SessionService } from './session.service';

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const WRONG = 'That email and password don’t match. Check them and try again.';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async signIn(dto: SignInDto, res: Response): Promise<{ next: 'signed_in' | 'code' }> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    const correct = await checkPassword(user?.passwordHash, dto.password);
    if (!user) throw signedOut(WRONG);
    if (user.lockedUntil && user.lockedUntil > new Date()) throw this.locked();
    if (!correct) {
      await this.recordFailure(user);
      throw signedOut(WRONG);
    }
    // Only said after the right password, so it doesn't reveal who has an account.
    if (user.status === 'SUSPENDED') throw new AppError(HttpStatus.FORBIDDEN, 'suspended', 'Your account is suspended. Please contact your administrator.');

    if (user.mfaEnabled) {
      await this.sessions.start(user.id, false, res);
      return { next: 'code' };
    }
    await this.completeSignIn(user, res);
    return { next: 'signed_in' };
  }

  async verifyCode(req: IncomingMessage, code: string, res: Response) {
    const pending = await this.sessions.awaitingCode(req);
    if (!pending) throw signedOut('Your sign-in timed out. Please start again.');
    const { user } = pending;
    if (user.lockedUntil && user.lockedUntil > new Date()) throw this.locked();
    if (!(await this.acceptCode(user, code))) {
      await this.recordFailure(user);
      throw invalid('That code isn’t right. Wait for a new one and try again.', { code: 'Check the code.' });
    }
    await this.sessions.revoke(pending.id, 'replaced after code');
    await this.completeSignIn(user, res);
  }

  /** Checks a sign-in typed at an office. Uses the same lockout and two-step rules, but opens no session here. */
  async verifyForOffice(email: string, password: string, code: string | null, office: { name: string; organisationId: string }): Promise<{ result: 'OK' | 'WRONG' | 'CODE_NEEDED'; userId: string | null }> {
    const wrong = { result: 'WRONG' as const, userId: null };
    const user = await this.prisma.user.findUnique({ where: { email } });
    const correct = await checkPassword(user?.passwordHash, password);
    if (!user || user.organisationId !== office.organisationId || user.status !== 'ACTIVE' || (user.lockedUntil && user.lockedUntil > new Date())) return wrong;
    if (!correct) {
      await this.recordFailure(user);
      return wrong;
    }
    if (user.mfaEnabled) {
      if (!code) return { result: 'CODE_NEEDED', userId: null };
      if (!(await this.acceptCode(user, code))) {
        await this.recordFailure(user);
        return wrong;
      }
    }
    const name = `${user.firstName} ${user.lastName}`;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { failedSignIns: 0, lockedUntil: null } });
      await this.audit.record(tx, { organisationId: user.organisationId, actor: { id: user.id, name }, action: 'auth.office_signed_in', targetType: 'user', targetId: user.id, targetLabel: name, summary: `Signed in at ${office.name}` });
    });
    return { result: 'OK', userId: user.id };
  }

  async signOut(res: Response) {
    const actor = RequestContext.actor();
    await this.sessions.revoke(actor.sessionId, 'signed out');
    this.sessions.clearCookie(res);
    await this.audit.record(this.prisma, { action: 'auth.signed_out', targetType: 'user', targetId: actor.userId, targetLabel: actor.name, summary: 'Signed out' });
  }

  async me() {
    const actor = RequestContext.actor();
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: {
        id: true, email: true, firstName: true, lastName: true, phone: true, mfaEnabled: true, lastSignInAt: true,
        branch: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        organisation: { select: { id: true, name: true, currency: true, timezone: true, supportEmail: true, phone: true } },
        employee: { select: { id: true } },
        roles: { select: { role: { select: { id: true, name: true } } } },
      },
    });
    return { ...user, roles: user.roles.map((r) => r.role), isSuperAdmin: actor.isSuperAdmin, permissions: Object.fromEntries(actor.permissions) };
  }

  async updateProfile(dto: ProfileDto) {
    const { userId } = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const after = await tx.user.update({ where: { id: userId }, data: dto });
      const flat = (u: User) => ({ 'First name': u.firstName, 'Last name': u.lastName, Phone: u.phone });
      const changes = this.audit.diff(flat(before), flat(after));
      if (changes.length) await this.audit.record(tx, { action: 'user.profile_updated', targetType: 'user', targetId: userId, targetLabel: `${after.firstName} ${after.lastName}`, summary: 'Updated their own profile', changes });
    });
  }

  /** Always succeeds, so it can't be used to find out who has an account. */
  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user?.status === 'ACTIVE') await this.prisma.$transaction((tx) => this.events.publish(tx, 'user.password_reset_requested', user.organisationId, { userId: user.id }));
  }

  async checkLink(kind: UserTokenKind, token: string) {
    const { user } = await this.findToken(this.prisma, kind, token);
    return { firstName: user.firstName, email: user.email };
  }

  /** Used for both first-time activation and password reset. */
  async setPasswordFromLink(kind: UserTokenKind, dto: SetPasswordDto) {
    const { user } = await this.findToken(this.prisma, kind, dto.token);
    assertGoodPassword(dto.password, user);
    const passwordHash = await hashPassword(dto.password);
    await this.prisma.$transaction(async (tx) => {
      const { id } = await this.findToken(tx, kind, dto.token);
      const { count } = await tx.userToken.updateMany({ where: { id, usedAt: null }, data: { usedAt: new Date() } });
      if (!count) throw this.badLink();
      await tx.userToken.deleteMany({ where: { userId: user.id, usedAt: null } });
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, passwordChangedAt: new Date(), status: 'ACTIVE', failedSignIns: 0, lockedUntil: null } });
      await this.sessions.revokeAll(tx, user.id, 'password set');
      const name = `${user.firstName} ${user.lastName}`;
      const activation = kind === 'ACTIVATION';
      await this.audit.record(tx, {
        organisationId: user.organisationId, actor: { id: user.id, name }, action: activation ? 'user.activated' : 'user.password_reset',
        targetType: 'user', targetId: user.id, targetLabel: name, summary: activation ? 'Activated their account' : 'Reset their password by email',
      });
      if (activation) await this.events.publish(tx, 'office.refresh', user.organisationId, { kind: 'operator', ids: [user.id] });
      else await this.events.publish(tx, 'user.password_changed', user.organisationId, { userId: user.id });
    });
  }

  async changePassword(dto: ChangePasswordDto) {
    const actor = RequestContext.actor();
    const user = await this.requirePassword(dto.currentPassword, 'currentPassword');
    assertGoodPassword(dto.newPassword, user, 'newPassword');
    if (dto.newPassword === dto.currentPassword) throw invalid('Choose a password you haven’t just used.', { newPassword: 'Choose a different password.' });
    const passwordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, passwordChangedAt: new Date() } });
      await this.sessions.revokeAll(tx, user.id, 'password changed', actor.sessionId);
      await this.audit.record(tx, { action: 'user.password_changed', targetType: 'user', targetId: user.id, targetLabel: actor.name, summary: 'Changed their password' });
      await this.events.publish(tx, 'user.password_changed', actor.organisationId, { userId: user.id });
    });
  }

  async listSessions() {
    const actor = RequestContext.actor();
    const rows = await this.prisma.session.findMany({
      where: { userId: actor.userId, revokedAt: null, verified: true, expiresAt: { gt: new Date() }, lastSeenAt: { gt: new Date(Date.now() - this.env.SESSION_IDLE_MINUTES * 60_000) } },
      select: { id: true, ip: true, userAgent: true, createdAt: true, lastSeenAt: true },
      orderBy: { lastSeenAt: 'desc' },
    });
    return rows.map((s) => ({ ...s, current: s.id === actor.sessionId }));
  }

  async endSession(id: string) {
    const { userId } = RequestContext.actor();
    if (!(await this.prisma.session.count({ where: { id, userId } }))) throw notFound('session');
    await this.sessions.revoke(id, 'ended by owner');
  }

  async startMfaSetup() {
    const actor = RequestContext.actor();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    if (user.mfaEnabled) throw invalid('Two-step sign-in is already on.');
    const secret = base32(randomBytes(20));
    await this.prisma.user.update({ where: { id: user.id }, data: { mfaSecret: encrypt(secret, this.env.ENCRYPTION_KEY), mfaLastStep: null } });
    const label = encodeURIComponent(`Korè Enterprise:${user.email}`);
    return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('Korè Enterprise')}` };
  }

  async enableMfa(code: string) {
    const actor = RequestContext.actor();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    if (user.mfaEnabled || !(await this.acceptCode(user, code))) throw invalid('That code isn’t right. Wait for a new one and try again.', { code: 'Check the code.' });
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { mfaEnabled: true } });
      await this.audit.record(tx, { action: 'user.mfa_enabled', targetType: 'user', targetId: user.id, targetLabel: actor.name, summary: 'Turned on two-step sign-in' });
    });
  }

  async disableMfa(password: string) {
    const actor = RequestContext.actor();
    const user = await this.requirePassword(password, 'password');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecret: null, mfaLastStep: null } });
      await this.audit.record(tx, { action: 'user.mfa_disabled', targetType: 'user', targetId: user.id, targetLabel: actor.name, summary: 'Turned off two-step sign-in' });
    });
  }

  private async completeSignIn(user: User, res: Response) {
    await this.sessions.start(user.id, true, res);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { failedSignIns: 0, lockedUntil: null, lastSignInAt: new Date() } });
      const name = `${user.firstName} ${user.lastName}`;
      await this.audit.record(tx, { organisationId: user.organisationId, actor: { id: user.id, name }, action: 'auth.signed_in', targetType: 'user', targetId: user.id, targetLabel: name, summary: 'Signed in' });
    });
  }

  private async recordFailure(user: User) {
    await this.prisma.$transaction(async (tx) => {
      const { failedSignIns } = await tx.user.update({ where: { id: user.id }, data: { failedSignIns: { increment: 1 } }, select: { failedSignIns: true } });
      const lock = failedSignIns >= MAX_FAILURES;
      if (lock) await tx.user.update({ where: { id: user.id }, data: { failedSignIns: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } });
      const name = `${user.firstName} ${user.lastName}`;
      await this.audit.record(tx, {
        organisationId: user.organisationId, actor: { id: null, name: 'Unknown person' }, action: lock ? 'auth.locked' : 'auth.failed', targetType: 'user', targetId: user.id, targetLabel: name,
        summary: lock ? `Locked ${name}’s account after ${MAX_FAILURES} failed sign-ins` : `Failed sign-in for ${name}`,
      });
    });
  }

  /** Marks the code as used in the same statement that checks it, so two requests can't share one code. */
  private async acceptCode(user: User, code: string): Promise<boolean> {
    if (!user.mfaSecret) return false;
    const step = matchTotp(decrypt(user.mfaSecret, this.env.ENCRYPTION_KEY), code, user.mfaLastStep);
    if (step === null) return false;
    const { count } = await this.prisma.user.updateMany({ where: { id: user.id, OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: step } }] }, data: { mfaLastStep: step } });
    return count === 1;
  }

  private async requirePassword(password: string, field: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: RequestContext.actor().userId } });
    if (!(await checkPassword(user.passwordHash, password))) throw invalid('Your current password isn’t right.', { [field]: 'This password isn’t right.' });
    return user;
  }

  private async findToken(db: Db, kind: UserTokenKind, token: string) {
    const found = await db.userToken.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    if (!found || found.kind !== kind || found.usedAt || found.expiresAt <= new Date() || found.user.status === 'SUSPENDED') throw this.badLink();
    return found;
  }

  private badLink = () => new AppError(HttpStatus.GONE, 'link_expired', 'This link has expired or was already used. Ask for a new one.');
  private locked = () => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'locked', `Too many failed attempts. Try again in ${LOCK_MINUTES} minutes, or reset your password.`);
}
