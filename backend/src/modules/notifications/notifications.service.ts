import type { IncomingMessage } from 'node:http';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { type ListQueryDto, paginate } from '../../common/pagination';
import { type Db, PrismaService } from '../../database/prisma.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { SessionService } from '../auth/session.service';

export interface NewNotification {
  category: string;
  title: string;
  body?: string;
  link?: string;
  dedupeKey?: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly sessions: SessionService,
  ) {}

  onModuleInit() {
    this.realtime.route('/ws/notifications', async (req, socket, head) => {
      if (!this.sessions.isTrustedOrigin(req.headers.origin)) return this.realtime.refuse(socket, 403);
      const actor = await this.sessions.authenticate(req as IncomingMessage);
      if (!actor) return this.realtime.refuse(socket, 401);
      this.realtime.join(actor.userId, await this.realtime.accept(req, socket, head));
    });
  }

  async notify(tx: Db, userIds: string[], n: NewNotification) {
    const unique = [...new Set(userIds)];
    if (!unique.length) return;
    await tx.notification.createMany({ data: unique.map((userId) => ({ userId, ...n })), skipDuplicates: true });
    setTimeout(() => unique.forEach((id) => this.realtime.notifyUser(id, 'notifications')), 100).unref();
  }

  async list(q: ListQueryDto, unreadOnly: boolean) {
    const where = { userId: RequestContext.actor().userId, ...(unreadOnly && { readAt: null }) };
    return paginate(q, (p) => this.prisma.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], omit: { userId: true, dedupeKey: true }, ...p }), () => this.prisma.notification.count({ where }));
  }

  unread() {
    return this.prisma.notification.count({ where: { userId: RequestContext.actor().userId, readAt: null } });
  }

  async markRead(ids?: string[]) {
    await this.prisma.notification.updateMany({ where: { userId: RequestContext.actor().userId, readAt: null, id: ids && { in: ids } }, data: { readAt: new Date() } });
  }
}
