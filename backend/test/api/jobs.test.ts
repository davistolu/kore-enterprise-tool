import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/create-app';
import { PrismaService } from '../../src/database/prisma.service';
import { JobRunner } from '../../src/infrastructure/jobs/job-runner';
import { TimerJobRunner } from '../../src/infrastructure/jobs/timer-job-runner';
import { World } from '../support/world';

const HOUR = 3_600_000;

describe('background work without Redis', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let world: World;
  beforeAll(async () => {
    world = await World.create();
    ({ app } = await createApp());
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
    await world.close();
  });
  beforeEach(() => prisma.jobRun.deleteMany({ where: { name: { startsWith: 'test-' } } }));

  /** A server that has just woken up. */
  const server = (name: string, work: () => Promise<void>, everyMs = HOUR) => {
    const jobs = new TimerJobRunner(prisma);
    jobs.every(name, everyMs, work);
    return jobs;
  };
  const ranAgo = (name: string, ms: number) => prisma.jobRun.upsert({ where: { name }, create: { name, ranAt: new Date(Date.now() - ms) }, update: { ranAt: new Date(Date.now() - ms) } });

  it('runs what fell due while the server slept, and nothing early', async () => {
    let runs = 0;
    const work = async () => void runs++;
    await server('test-a', work).catchUp();
    expect(runs).toBe(1);
    await server('test-a', work).catchUp();
    expect(runs).toBe(1);
    await ranAgo('test-a', 2 * HOUR);
    await server('test-a', work).catchUp();
    expect(runs).toBe(2);
  });

  it('lets one copy do each run', async () => {
    let runs = 0;
    const work = async () => void runs++;
    await Promise.all(Array.from({ length: 6 }, () => server('test-b', work).catchUp()));
    expect(runs).toBe(1);
  });

  it('tries a failed job again after five minutes', async () => {
    let runs = 0;
    const work = async () => {
      if (++runs === 1) throw new Error('no luck');
    };
    await server('test-c', work).catchUp();
    await server('test-c', work).catchUp();
    expect(runs).toBe(1);
    const row = await prisma.jobRun.findUniqueOrThrow({ where: { name: 'test-c' } });
    await ranAgo('test-c', Date.now() - row.ranAt.getTime() + 5 * 60_000);
    await server('test-c', work).catchUp();
    expect(runs).toBe(2);
  });

  it('waits for a run that is already going, then does the newer work too', async () => {
    let runs = 0;
    const jobs = server('test-d', async () => {
      await new Promise((r) => setTimeout(r, 30));
      runs++;
    }, 1_000);
    await Promise.all([jobs.finish('test-d'), jobs.finish('test-d')]);
    expect(runs).toBe(2);
    jobs.onApplicationShutdown();
  });

  it('finishes the work a request caused before answering', async () => {
    // Without the usual timers, as on a host that pauses the server.
    app.get(JobRunner).runSoon = () => undefined;
    const { email } = await world.user('super_admin');
    await request(app.getHttpServer()).post('/api/v1/auth/forgot-password').set('X-Requested-With', 'kore-enterprise').send({ email }).expect((r) => expect(r.status).toBeLessThan(300));
    const events = await prisma.domainEvent.findMany({ where: { organisationId: world.organisationId } });
    expect(events.map((e) => e.status)).toEqual(['DONE']);
  });

  it('can be woken once a day by the host, without signing in', async () => {
    await prisma.jobRun.deleteMany();
    const fresh = (await createApp()).app;
    await fresh.init();
    try {
      await request(fresh.getHttpServer()).get('/api/v1/health/wake').expect(200, { status: 'ok' });
      const names = (await prisma.jobRun.findMany()).map((r) => r.name);
      expect(names).toEqual(expect.arrayContaining(['regular-payments', 'remind-approvals', 'document-expiry', 'late-tasks', 'repeating-checklists', 'vehicle-papers']));
    } finally {
      await fresh.close();
    }
  });
});
