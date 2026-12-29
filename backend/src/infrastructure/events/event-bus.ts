import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { DomainEvent, Prisma } from '../../generated/prisma/client';
import { RequestContext } from '../../common/context/request-context';
import { JobRunner } from '../jobs/job-runner';
import type { DomainEvents, EventType } from './event-types';

export const DISPATCH_EVENTS = 'dispatch-events';
const MAX_ATTEMPTS = 8;

interface Handler {
  name: string;
  handle: (payload: never, event: DomainEvent, tx: Db) => Promise<void>;
}

/**
 * Transactional outbox. `publish` stores the event in the caller's transaction, so an event exists exactly
 * when its change does. Each handler then runs once per event, in its own transaction together with a
 * delivery row. A crash or retry re-runs only the handlers that didn't finish.
 *
 * Database work in a handler is exactly-once. Outside effects, such as an email, are at-least-once.
 */
@Injectable()
export class EventBus implements OnApplicationBootstrap {
  private readonly log = new Logger('Events');
  private readonly handlers = new Map<string, Handler[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
  ) {}

  onApplicationBootstrap() {
    this.jobs.every(DISPATCH_EVENTS, 5_000, () => this.dispatchPending());
  }

  on<T extends EventType>(type: T, name: string, handle: (payload: DomainEvents[T], event: DomainEvent, tx: Db) => Promise<void>) {
    const list = this.handlers.get(type) ?? [];
    if (list.some((h) => h.name === name)) throw new Error(`Handler ${name} is registered twice for ${type}.`);
    list.push({ name, handle: handle as Handler['handle'] });
    this.handlers.set(type, list);
  }

  async publish<T extends EventType>(tx: Db, type: T, organisationId: string, payload: DomainEvents[T]): Promise<string> {
    const context = RequestContext.get();
    const event = await tx.domainEvent.create({
      data: { organisationId, type, payload: payload as Prisma.InputJsonValue, actorId: context?.actor?.userId },
      select: { id: true },
    });
    if (context) context.published = true;
    // Slight delay so the caller's transaction has committed. The regular run catches anything missed.
    setTimeout(() => this.jobs.runSoon(DISPATCH_EVENTS), 50).unref();
    return event.id;
  }

  /** Works through everything that is due. Safe to run on several servers at once. */
  async dispatchPending() {
    for (;;) {
      const claimed = await this.claim();
      if (!claimed.length) return;
      for (const e of claimed) await this.process(e);
    }
  }

  /** Reserves a batch by pushing its next attempt into the future. If this process dies, it is retried then. */
  private claim(): Promise<DomainEvent[]> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM domain_events WHERE status = 'PENDING' AND next_attempt_at <= now()
        ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED`;
      if (!rows.length) return [];
      const ids = rows.map((r) => r.id);
      await tx.domainEvent.updateMany({ where: { id: { in: ids } }, data: { nextAttemptAt: new Date(Date.now() + 120_000), attempts: { increment: 1 } } });
      return tx.domainEvent.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: 'asc' } });
    });
  }

  private async process(event: DomainEvent) {
    const errors: string[] = [];
    for (const h of this.handlers.get(event.type) ?? []) {
      try {
        await this.prisma.$transaction(
          async (tx) => {
            const { count } = await tx.eventDelivery.createMany({ data: [{ eventId: event.id, handler: h.name }], skipDuplicates: true });
            if (count) await h.handle(event.payload as never, event, tx);
          },
          { timeout: 20_000 },
        );
      } catch (e) {
        errors.push(`${h.name}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500));
      }
    }
    if (!errors.length) {
      await this.prisma.domainEvent.update({ where: { id: event.id }, data: { status: 'DONE', finishedAt: new Date(), lastError: null } });
      return;
    }
    const givingUp = event.attempts >= MAX_ATTEMPTS;
    this.log.warn(`${event.type} ${event.id} attempt ${event.attempts} failed${givingUp ? ', giving up' : ''}: ${errors.join(' | ')}`);
    await this.prisma.domainEvent.update({
      where: { id: event.id },
      data: { status: givingUp ? 'FAILED' : 'PENDING', lastError: errors.join('\n'), nextAttemptAt: new Date(Date.now() + Math.min(3_600_000, 5_000 * 2 ** event.attempts)) },
    });
  }
}
