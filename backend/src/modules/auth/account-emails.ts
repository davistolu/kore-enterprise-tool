import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { newToken, sha256 } from '../../common/utils/crypto';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import type { Db } from '../../database/prisma.service';
import type { UserTokenKind } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { Mailer } from '../../infrastructure/mail/mailer';
import { NotificationsService } from '../notifications/notifications.service';

const INVITE_DAYS = 7;
const RESET_MINUTES = 30;

/** Reacts to account events. The link is made here, not in the event, so no usable token is ever stored. */
@Injectable()
export class AccountEmails implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly mailer: Mailer,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit() {
    this.events.on('user.password_reset_requested', 'send-reset', async ({ userId }, _e, tx) => {
      // Making a link here would cancel one an administrator has already handed over.
      if (!this.mailer.on) return;
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (user?.status !== 'ACTIVE') return;
      const url = await this.link(tx, userId, 'PASSWORD_RESET', RESET_MINUTES * 60_000, 'reset-password');
      await this.mailer.send({
        to: user.email, subject: 'Reset your password',
        lines: [`Hello ${user.firstName},`, `Use the button below to choose a new password. It works once and expires in ${RESET_MINUTES} minutes.`, 'If you didn’t ask for this, you can ignore this email.'],
        button: { label: 'Choose a new password', url },
      });
    });

    this.events.on('user.password_changed', 'tell-owner', async ({ userId }, _e, tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (user) await this.mailer.send({ to: user.email, subject: 'Your password was changed', lines: [`Hello ${user.firstName},`, 'Your password was just changed and your other devices were signed out.', 'If this wasn’t you, contact your administrator straight away.'] });
    });

    this.events.on('user.roles_changed', 'tell-owner', ({ userId, roles }, e, tx) =>
      this.notifications.notify(tx, [userId], { category: 'account', title: 'Your access has changed', body: roles.length ? `Your roles are now: ${roles.join(', ')}.` : 'You no longer have any roles.', link: '/account', dedupeKey: e.id }),
    );
  }

  /** For an administrator to copy and pass on. Whoever holds it can choose the password. */
  async linkFor(tx: Db, userId: string, invited: boolean) {
    const ms = (invited ? INVITE_DAYS : 1) * 86_400_000;
    return { url: await this.link(tx, userId, invited ? 'ACTIVATION' : 'PASSWORD_RESET', ms, invited ? 'activate' : 'reset-password'), expiresAt: new Date(Date.now() + ms) };
  }

  private async link(tx: Db, userId: string, kind: UserTokenKind, lifetimeMs: number, page: string) {
    await tx.userToken.deleteMany({ where: { userId, kind, usedAt: null } });
    const token = newToken();
    await tx.userToken.create({ data: { userId, kind, tokenHash: sha256(token), expiresAt: new Date(Date.now() + lifetimeMs) } });
    // After the # so the token never reaches server logs or other sites.
    return `${this.env.WEB_URL}/${page}#${token}`;
  }
}
