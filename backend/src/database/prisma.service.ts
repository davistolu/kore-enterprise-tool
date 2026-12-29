import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { postgresAdapter } from './adapter';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';
import { Prisma, PrismaClient } from '../generated/prisma/client';

/** Either the main client or a transaction. Services accept this so they can join a caller's transaction. */
export type Db = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: postgresAdapter(env.DATABASE_URL) });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
