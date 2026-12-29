import { Controller, Get, HttpStatus, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/access.decorators';
import { AppError } from '../../common/errors';
import { databaseProblem } from '../../database/problem';
import { PrismaService } from '../../database/prisma.service';
import { JobRunner } from '../../infrastructure/jobs/job-runner';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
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
