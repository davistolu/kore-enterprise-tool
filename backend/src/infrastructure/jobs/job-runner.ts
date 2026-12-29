/** Runs named background jobs. Two implementations: BullMQ when Redis is configured, timers when it isn't. */
export abstract class JobRunner {
  /** Runs `work` repeatedly. Runs of the same job never overlap within a process. */
  abstract every(name: string, everyMs: number, work: () => Promise<void>): void;
  /** Runs a registered job as soon as possible. */
  abstract runSoon(name: string): void;
  abstract readonly kind: 'redis' | 'in-process';
}
