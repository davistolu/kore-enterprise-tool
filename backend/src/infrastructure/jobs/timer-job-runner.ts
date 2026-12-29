import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { JobRunner } from './job-runner';

interface Job {
  work: () => Promise<void>;
  running: boolean;
  again: boolean;
}

/** For development and single-server installs. Durable state lives in PostgreSQL, so a restart loses nothing. */
export class TimerJobRunner extends JobRunner implements OnApplicationShutdown {
  readonly kind = 'in-process';
  private readonly log = new Logger('Jobs');
  private readonly jobs = new Map<string, Job>();
  private readonly timers: NodeJS.Timeout[] = [];
  private stopped = false;

  every(name: string, everyMs: number, work: () => Promise<void>) {
    this.jobs.set(name, { work, running: false, again: false });
    const t = setInterval(() => void this.run(name), everyMs);
    t.unref();
    this.timers.push(t);
  }

  runSoon(name: string) {
    setImmediate(() => void this.run(name));
  }

  private async run(name: string) {
    const job = this.jobs.get(name);
    if (!job || this.stopped) return;
    if (job.running) {
      job.again = true;
      return;
    }
    job.running = true;
    try {
      do {
        job.again = false;
        await job.work();
      } while (job.again && !this.stopped);
    } catch (e) {
      this.log.error(`${name} failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      job.running = false;
    }
  }

  onApplicationShutdown() {
    this.stopped = true;
    this.timers.forEach(clearInterval);
  }
}
