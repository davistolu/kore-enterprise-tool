import { randomUUID } from 'node:crypto';
import { Controller, Get, HttpStatus, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/access.decorators';
import { AppError } from '../../common/errors';
import { databaseProblem } from '../../database/problem';
import { PrismaService } from '../../database/prisma.service';
import { JobRunner } from '../../infrastructure/jobs/job-runner';
import { FileStore, StorageDown } from '../../infrastructure/storage/file-store';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    private readonly files: FileStore,
  ) {}

  @Get()
  @Public()
  @SkipThrottle()
  async check() {
    try {
      // Reads a real table, so a database without its tables doesn't pass.
      await this.prisma.permission.findFirst({ select: { key: true } });
      return { status: 'ok' };
    } catch (e) {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'unavailable', databaseProblem(e));
    }
  }

  /** Saves, reads and removes a tiny file, because a key can be allowed one of those and not the others. */
  @Get('files')
  @Public()
  async checkFiles() {
    const key = `health/${randomUUID()}.txt`;
    try {
      await this.files.put(key, Buffer.from('ok'), 'text/plain');
      if ((await this.files.get(key))?.toString() !== 'ok') throw new StorageDown('A saved file did not come back.');
      await this.files.remove(key);
      return { status: 'ok' };
    } catch (e) {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'files_unavailable', e instanceof StorageDown ? e.reason : 'Files could not be stored.');
    }
  }

  /** Called by the host once a day, so reminders still go out when nobody uses the app. Only does what is due, so anyone may call it. */
  @Get('wake')
  @Public()
  async wake() {
    await this.jobs.catchUp();
    return { status: 'ok' };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
