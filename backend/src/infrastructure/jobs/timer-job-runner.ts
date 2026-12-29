import { Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { PrismaService } from '../../database/prisma.service';
import { JobRunner } from './job-runner';

interface Job {
  everyMs: number;
  work: () => Promise<void>;
  running: Promise<void> | null;
  again: boolean;
}

const MINUTE = 60_000;
/** A failed job is tried again after this long, or after its usual wait if that is shorter. */
const RETRY_MS = 5 * MINUTE;
/** The check itself runs each minute, so a job due every minute mustn't miss its turn by a few milliseconds. */
const SLACK_MS = 5_000;

/**
 * Background work without Redis. Jobs that run each minute or less often keep their last run in PostgreSQL, so
 * they catch up after the server has slept, and only one copy of the server does each run.
 */
export class TimerJobRunner extends JobRunner implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly kind = 'in-process';
  private readonly log = new Logger('Jobs');
  private readonly jobs = new Map<string, Job>();
  private readonly timers: NodeJS.Timeout[] = [];
  private catching: Promise<void> | null = null;
  private lookedAt = 0;
  private stopped = false;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  every(name: string, everyMs: number, work: () => Promise<void>) {
    this.jobs.set(name, { everyMs, work, running: null, again: false });
    if (everyMs < MINUTE) this.repeat(everyMs, () => void this.finish(name));
  }

  onApplicationBootstrap() {
    this.repeat(MINUTE, () => void this.catchUp());
  }

  runSoon(name: string) {
    setImmediate(() => void this.finish(name));
  }

  finish(name: string): Promise<void> {
    const job = this.jobs.get(name);
    if (!job || this.stopped) return Promise.resolve();
    if (job.running) {
      job.again = true;
      return job.running;
    }
    job.running = this.run(name, job).then(() => void (job.running = null));
    return job.running;
  }

  catchUp(): Promise<void> {
    if (this.catching) return this.catching;
    if (this.stopped || Date.now() - this.lookedAt < MINUTE - SLACK_MS) return Promise.resolve();
    this.lookedAt = Date.now();
    this.catching = this.runDue()
      .catch((e: unknown) => this.log.error(`Couldn't look for due jobs: ${message(e)}`))
      .then(() => void (this.catching = null));
    return this.catching;
  }

  private async runDue() {
    const lasting = [...this.jobs].filter(([, j]) => j.everyMs >= MINUTE);
    if (!lasting.length) return;
    const last = new Map((await this.prisma.jobRun.findMany()).map((r) => [r.name, r.ranAt.getTime()]));
    for (const [name, job] of lasting) {
      if (this.stopped) return;
      if (Date.now() - (last.get(name) ?? 0) < job.everyMs - SLACK_MS) continue;
      if (!(await this.claim(name, job.everyMs))) continue;
      if (!(await this.run(name, job))) await this.retryLater(name, job.everyMs);
    }
  }

  /** Only one copy of the server gets a yes for each run. The database's clock decides, because copies can disagree. */
  private async claim(name: string, everyMs: number) {
    const rows = await this.prisma.$queryRaw<unknown[]>`
      INSERT INTO job_runs (name, ran_at) VALUES (${name}, now())
      ON CONFLICT (name) DO UPDATE SET ran_at = now() WHERE job_runs.ran_at <= now() - ${everyMs - SLACK_MS} * interval '1 millisecond'
      RETURNING name`;
    return rows.length > 0;
  }

  private async retryLater(name: string, everyMs: number) {
    const early = Math.max(0, everyMs - RETRY_MS);
    await this.prisma.$executeRaw`UPDATE job_runs SET ran_at = now() - ${early} * interval '1 millisecond' WHERE name = ${name}`;
  }

  private async run(name: string, job: Job) {
    try {
      do {
        job.again = false;
        await job.work();
      } while (job.again && !this.stopped);
      return true;
    } catch (e) {
      this.log.error(`${name} failed: ${message(e)}`);
      return false;
    }
  }

  private repeat(everyMs: number, what: () => void) {
    const t = setInterval(what, everyMs);
    t.unref();
    this.timers.push(t);
  }

  onApplicationShutdown() {
    this.stopped = true;
    this.timers.forEach(clearInterval);
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
