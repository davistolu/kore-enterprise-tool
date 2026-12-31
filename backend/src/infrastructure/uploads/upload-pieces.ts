import { type CallHandler, type ExecutionContext, Injectable, mixin, type NestInterceptor, type OnApplicationBootstrap, type Type } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { from, type Observable, of, switchMap } from 'rxjs';
import { RequestContext } from '../../common/context/request-context';
import { invalid } from '../../common/errors';
import { PrismaService } from '../../database/prisma.service';
import { JobRunner } from '../jobs/job-runner';

const HOUR = 3_600_000;
const MOST_PIECES = 30;
/** What one person may have waiting, so unfinished uploads can't fill the database. */
const MOST_WAITING = 150 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Keeps the parts of large files until the last one arrives. They wait in the database, because each part can reach a different copy of the API. */
@Injectable()
export class UploadPieces implements OnApplicationBootstrap {
  constructor(private readonly prisma: PrismaService, private readonly jobs: JobRunner) {}

  onApplicationBootstrap() {
    this.jobs.every('unfinished-uploads', HOUR, () => this.tidy());
  }

  async keep(userId: string, uploadId: string, number: number, data: Buffer, limit: number) {
    const waiting = await this.prisma.uploadPiece.findMany({ where: { userId, number: { not: number } }, select: { uploadId: true, size: true } });
    const sum = (l: { size: number }[]) => l.reduce((t, p) => t + p.size, data.length);
    if (sum(waiting.filter((p) => p.uploadId === uploadId)) > limit) throw tooLarge(limit);
    if (sum(waiting) > MOST_WAITING) throw invalid('Too many files are being sent at once. Wait for them to finish, or try again in an hour.');
    const row = { data: new Uint8Array(data), size: data.length };
    // Sent again after a broken connection, a part simply takes its own place.
    await this.prisma.uploadPiece.upsert({ where: { userId_uploadId_number: { userId, uploadId, number } }, create: { userId, uploadId, number, ...row }, update: row });
  }

  /** Puts the file together and forgets the parts. */
  async join(userId: string, uploadId: string, last: Buffer, count: number, limit: number): Promise<Buffer> {
    const pieces = await this.prisma.uploadPiece.findMany({ where: { userId, uploadId }, orderBy: { number: 'asc' }, select: { number: true, size: true } });
    if (pieces.length !== count - 1 || pieces.some((p, i) => p.number !== i + 1)) throw invalid('Part of the file didn’t arrive. Please try again.', { file: 'Part of it didn’t arrive. Try again.' });
    const forget = () => this.prisma.uploadPiece.deleteMany({ where: { userId, uploadId } });
    const size = pieces.reduce((t, p) => t + p.size, last.length);
    if (size > limit) {
      await forget();
      throw tooLarge(limit);
    }
    // One part at a time, so a large file is never held in memory several times over.
    const whole = Buffer.allocUnsafe(size);
    let at = 0;
    for (const { number } of pieces) {
      const { data } = await this.prisma.uploadPiece.findUniqueOrThrow({ where: { userId_uploadId_number: { userId, uploadId, number } }, select: { data: true } });
      whole.set(data, at);
      at += data.length;
    }
    whole.set(last, at);
    await forget();
    return whole;
  }

  async tidy(now = Date.now()) {
    await this.prisma.uploadPiece.deleteMany({ where: { createdAt: { lt: new Date(now - HOUR) } } });
  }
}

const tooLarge = (limit: number) => {
  const m = `That file is larger than ${Math.round(limit / 1024 / 1024)} MB.`;
  return invalid(m, { file: m });
};

type Options = NonNullable<Parameters<typeof FileInterceptor>[1]> & { limits: { fileSize: number } };
interface Sent { buffer: Buffer; size: number }

/**
 * Accepts a file whole, or in parts sent to the same address one after another. Only the last part reaches the
 * handler, with the whole file in place. Permission is checked for every part, because each is an ordinary request.
 */
export function FileInPieces(field: string, options: Options): Type<NestInterceptor> {
  const limit = options.limits.fileSize;
  const whole = new (FileInterceptor(field, options))();
  @Injectable()
  class PiecesInterceptor implements NestInterceptor {
    constructor(private readonly pieces: UploadPieces) {}

    async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      const req = context.switchToHttp().getRequest<Request & { file?: Sent }>();
      const id = req.get('x-upload-id');
      const part = req.get('x-upload-piece');
      if (!id && !part) return whole.intercept(context, next);
      const [, number, count] = (/^(\d{1,2})\/(\d{1,2})$/.exec(part ?? '') ?? []).map(Number);
      if (!id || !UUID.test(id) || !number || number > count || count > MOST_PIECES) throw invalid('The file wasn’t sent correctly. Please try again.');
      const { userId } = RequestContext.actor();
      return whole.intercept(context, {
        handle: () =>
          from(
            (async () => {
              if (!req.file?.buffer?.length) throw invalid('Choose a file.', { [field]: 'Choose a file.' });
              if (number < count) {
                await this.pieces.keep(userId, id.toLowerCase(), number, req.file.buffer, limit);
                return false;
              }
              req.file.buffer = await this.pieces.join(userId, id.toLowerCase(), req.file.buffer, count, limit);
              req.file.size = req.file.buffer.length;
              return true;
            })(),
          ).pipe(
            switchMap((complete) => {
              if (complete) return next.handle();
              context.switchToHttp().getResponse<Response>().status(202);
              return of(undefined);
            }),
          ),
      });
    }
  }
  return mixin(PiecesInterceptor);
}
