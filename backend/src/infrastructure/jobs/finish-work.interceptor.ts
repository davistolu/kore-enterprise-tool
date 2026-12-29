import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { mergeMap, type Observable } from 'rxjs';
import { RequestContext } from '../../common/context/request-context';
import { DISPATCH_EVENTS } from '../events/event-bus';
import { JobRunner } from './job-runner';

/** Nobody waits longer than this. Anything unfinished carries on with the next request. */
const MOST_MS = 3_000;

/**
 * Some hosts, Vercel among them, pause the server the moment it has answered. So the work a request caused, and any
 * job that fell due while the server slept, is done before the answer goes out.
 */
@Injectable()
export class FinishWork implements NestInterceptor {
  constructor(private readonly jobs: JobRunner) {}

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const due = this.jobs.catchUp();
    return next.handle().pipe(
      mergeMap(async (answer: unknown) => {
        const caused = RequestContext.get()?.published ? this.jobs.finish(DISPATCH_EVENTS) : undefined;
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([Promise.all([due, caused]), new Promise((r) => (timer = setTimeout(r, MOST_MS)))]);
        clearTimeout(timer);
        return answer;
      }),
    );
  }
}
