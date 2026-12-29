/** Runs named background jobs. Two implementations: BullMQ when Redis is configured, PostgreSQL and timers when it isn't. */
export abstract class JobRunner {
  /** Runs `work` repeatedly. Runs of the same job never overlap within a process. */
  abstract every(name: string, everyMs: number, work: () => Promise<void>): void;
  /** Runs a registered job as soon as possible. */
  abstract runSoon(name: string): void;
  /** Runs a job now and waits for it, for hosts that pause the server as soon as it has answered. */
  abstract finish(name: string): Promise<void>;
  /** Runs whatever fell due while the server was asleep, and waits for it. */
  abstract catchUp(): Promise<void>;
  abstract readonly kind: 'redis' | 'in-process';
}
