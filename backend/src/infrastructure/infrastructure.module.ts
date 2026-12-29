import path from 'node:path';
import { Global, Module } from '@nestjs/common';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { Copies } from './copies/copies.service';
import { EventBus } from './events/event-bus';
import { BullJobRunner } from './jobs/bull-job-runner';
import { JobRunner } from './jobs/job-runner';
import { TimerJobRunner } from './jobs/timer-job-runner';
import { FileMailer, NoMailer, Mailer, SmtpMailer } from './mail/mailer';
import { DiskFiles, FileStore, S3Files } from './storage/file-store';
import { RealtimeService } from './realtime/realtime.service';
import { UploadPieces } from './uploads/upload-pieces';

/** Picks an adapter for each outside service from the settings. Business modules only see the abstract type. */
@Global()
@Module({
  providers: [
    Copies,
    EventBus,
    RealtimeService,
    UploadPieces,
    { provide: JobRunner, inject: [ENV, PrismaService], useFactory: (env: Env, prisma: PrismaService) => (env.REDIS_URL ? new BullJobRunner(env.REDIS_URL) : new TimerJobRunner(prisma)) },
    {
      provide: Mailer,
      inject: [ENV],
      useFactory: (env: Env) => {
        if (env.SMTP_URL) return new SmtpMailer(env.SMTP_URL, env.EMAIL_FROM);
        if (env.NODE_ENV === 'production') return new NoMailer();
        return new FileMailer(path.resolve('.local', 'mail'));
      },
    },
    {
      provide: FileStore,
      inject: [ENV],
      useFactory: (env: Env) => {
        if (env.S3_BUCKET) return new S3Files(env);
        if (env.FILES_DIR) return new DiskFiles(path.resolve(env.FILES_DIR));
        if (env.NODE_ENV === 'production') throw new Error('Set S3_BUCKET, or FILES_DIR for a single server, so files are kept somewhere safe.');
        return new DiskFiles(path.resolve('.local', env.NODE_ENV === 'test' ? 'test-files' : 'files'));
      },
    },
  ],
  exports: [Copies, UploadPieces, EventBus, RealtimeService, JobRunner, Mailer, FileStore],
})
export class InfrastructureModule {}
