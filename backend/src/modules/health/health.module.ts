import { Controller, Get, HttpStatus, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/access.decorators';
import { AppError } from '../../common/errors';
import { PrismaService } from '../../database/prisma.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Public()
  @SkipThrottle()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok' };
    } catch {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'unavailable', 'The database is not reachable.');
    }
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
