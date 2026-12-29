import { Injectable, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { SessionService } from '../auth/session.service';
import { NotificationsService } from '../notifications/notifications.service';

/** What happens by itself when someone leaves. Each step is separate, runs once, and is retried alone if it fails. */
@Injectable()
export class LeavingSteps implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    const System = { id: null, name: 'Korè Enterprise' };

    this.events.on('employee.status_changed', 'cards.cancel-for-leaver', async (p, e, tx) => {
      if (p.to !== 'LEFT') return;
      const cards = await tx.card.findMany({ where: { employeeId: p.employeeId, status: { not: 'REVOKED' } }, include: { employee: true } });
      for (const c of cards) {
        await tx.card.update({ where: { id: c.id }, data: { status: 'REVOKED', statusReason: 'Left the company', endedAt: new Date() } });
        await this.audit.record(tx, { organisationId: e.organisationId, actor: System, action: 'card.revoked', targetType: 'card', targetId: c.id, targetLabel: `${c.employee.firstName} ${c.employee.lastName}`, summary: `Cancelled ${c.employee.firstName} ${c.employee.lastName}’s staff card because they left` });
      }
      if (cards.length) await this.events.publish(tx, 'office.refresh', e.organisationId, { kind: 'card', ids: cards.map((c) => c.id) });
    });

    this.events.on('employee.status_changed', 'id-cards.cancel-for-leaver', async (p, e, tx) => {
      if (p.to !== 'LEFT') return;
      for (const c of await tx.idCard.findMany({ where: { employeeId: p.employeeId, status: 'ACTIVE' } })) {
        await tx.idCard.update({ where: { id: c.id }, data: { status: 'CANCELLED', statusReason: 'Left the company', endedAt: new Date() } });
        await this.audit.record(tx, { organisationId: e.organisationId, actor: System, action: 'id_card.cancelled', targetType: 'id_card', targetId: c.id, targetLabel: c.name, summary: `Cancelled ${c.name}’s ID card because they left` });
      }
    });

    this.events.on('employee.status_changed', 'account.suspend-for-leaver', async (p, e, tx) => {
      if (p.to !== 'LEFT') return;
      const user = await tx.user.findFirst({ where: { employee: { id: p.employeeId }, status: { not: 'SUSPENDED' } }, include: { roles: { include: { role: true } } } });
      if (!user) return;
      const name = `${user.firstName} ${user.lastName}`;
      // Closing the last administrator's account would lock everyone out, so a person has to deal with that one.
      if (user.roles.some((r) => r.role.isLocked)) {
        const admins = await tx.user.findMany({ where: { organisationId: e.organisationId, status: 'ACTIVE', id: { not: user.id }, roles: { some: { role: { isLocked: true } } } }, select: { id: true } });
        if (!admins.length) throw new Error(`${name} is the only Super Administrator. Give someone else that role, then suspend this account.`);
      }
      await tx.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED', suspendedReason: 'Left the company' } });
      await this.sessions.revokeAll(tx, user.id, 'left the company');
      await this.audit.record(tx, { organisationId: e.organisationId, actor: System, action: 'user.suspended', targetType: 'user', targetId: user.id, targetLabel: name, summary: `Suspended ${name}’s account because they left` });
      await this.events.publish(tx, 'user.suspended', e.organisationId, { userId: user.id });
    });

    this.events.on('employee.status_changed', 'manager.tell', async (p, e, tx) => {
      if (p.to !== 'LEFT' && p.to !== 'SUSPENDED') return;
      const who = await tx.employee.findUniqueOrThrow({ where: { id: p.employeeId }, include: { manager: true, department: true } });
      const people = [who.manager?.userId, who.department.headUserId].filter((v): v is string => Boolean(v) && v !== who.userId);
      await this.notifications.notify(tx, people, { category: 'people', title: `${who.firstName} ${who.lastName} ${p.to === 'LEFT' ? 'has left' : 'is suspended'}`, body: 'Check any work or approvals waiting on them.', link: `/people/${who.id}`, dedupeKey: e.id });
    });
  }
}
