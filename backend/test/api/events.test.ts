import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus } from '../../src/infrastructure/events/event-bus';
import { World } from '../support/world';

let w: World;
let bus: EventBus;
beforeAll(async () => {
  w = await World.create();
  bus = w.app.get(EventBus);
});
afterAll(() => w.close());

describe('event outbox', () => {
  it('drops the event when the change is rolled back', async () => {
    const before = await w.prisma.domainEvent.count();
    await expect(
      w.prisma.$transaction(async (tx) => {
        await bus.publish(tx, 'user.suspended', w.organisationId, { userId: 'x' });
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await w.prisma.domainEvent.count()).toBe(before);
  });

  it('retries only the handler that failed, and undoes its partial work', async () => {
    const u = await w.user('employee');
    const runs = { steady: 0, flaky: 0 };
    bus.on('user.suspended', 'steady', async () => void runs.steady++);
    bus.on('user.suspended', 'flaky', async (_p, _e, tx) => {
      await tx.notification.create({ data: { userId: u.id, category: 'test', title: 'x' } });
      if (++runs.flaky === 1) throw new Error('first try fails');
    });
    const id = await w.prisma.$transaction((tx) => bus.publish(tx, 'user.suspended', w.organisationId, { userId: u.id }));
    await w.settle();
    const failed = await w.prisma.domainEvent.findUniqueOrThrow({ where: { id } });
    expect(failed.status).toBe('PENDING');
    expect(failed.lastError).toContain('first try fails');
    expect(await w.prisma.notification.count({ where: { userId: u.id } })).toBe(0);

    await w.prisma.domainEvent.update({ where: { id }, data: { nextAttemptAt: new Date() } });
    await Promise.all([w.settle(), w.settle(), w.settle()]);
    expect((await w.prisma.domainEvent.findUniqueOrThrow({ where: { id } })).status).toBe('DONE');
    expect(runs).toEqual({ steady: 1, flaky: 2 });
    expect(await w.prisma.notification.count({ where: { userId: u.id } })).toBe(1);
  });
});

describe('stored times', () => {
  it('match the database clock whatever zone the server is set to', async () => {
    const u = await w.user('employee');
    await w.prisma.user.update({ where: { id: u.id }, data: { lockedUntil: new Date() } });
    const [row] = await w.prisma.$queryRaw<{ gap: number }[]>`SELECT abs(extract(epoch FROM (locked_until - now())))::float8 AS gap FROM users WHERE id = ${u.id}::uuid`;
    expect(row.gap).toBeLessThan(10);
  });
});
