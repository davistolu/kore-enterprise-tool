import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { JobRunner } from './job-runner';

const QUEUE = 'kore-enterprise';

/** Shares work between API servers: each scheduled run is picked up by one of them. */
export class BullJobRunner extends JobRunner implements OnApplicationShutdown {
  readonly kind = 'redis';
  private readonly log = new Logger('Jobs');
  private readonly jobs = new Map<string, () => Promise<void>>();
  private readonly queue: Queue;
  private readonly worker: Worker;

  constructor(redisUrl: string) {
    super();
    const connection = { url: redisUrl, maxRetriesPerRequest: null };
    this.queue = new Queue(QUEUE, { connection, defaultJobOptions: { removeOnComplete: 100, removeOnFail: 500 } });
    this.worker = new Worker(QUEUE, async (job) => this.jobs.get(job.name)?.(), { connection, concurrency: 5 });
    this.worker.on('failed', (job, e) => this.log.error(`${job?.name} failed: ${e.message}`));
    this.queue.on('error', (e) => this.log.error(`Redis: ${e.message}`));
    this.worker.on('error', (e) => this.log.error(`Redis: ${e.message}`));
  }

  every(name: string, everyMs: number, work: () => Promise<void>) {
    this.jobs.set(name, work);
    this.queue.upsertJobScheduler(name, { every: everyMs }, { name }).catch((e: Error) => this.log.error(`Couldn't schedule ${name}: ${e.message}`));
  }

  runSoon(name: string) {
    this.queue.add(name, {}).catch((e: Error) => this.log.error(`Couldn't queue ${name}: ${e.message}`));
  }

  // The workers share this through Redis, which needs a server that stays on.
  finish = (name: string) => Promise.resolve(this.runSoon(name));
  catchUp = () => Promise.resolve();

  async onApplicationShutdown() {
    await this.worker.close();
    await this.queue.close();
  }
}
