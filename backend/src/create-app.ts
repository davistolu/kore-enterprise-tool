import type { Server } from 'node:http';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { crossSiteGuard, requestContext } from './common/request.middleware';
import { ENV } from './config/config.module';
import type { Env } from './config/env';
import { RealtimeService } from './infrastructure/realtime/realtime.service';

/** Without the hundreds of lines Nest prints about its own parts, which push a start-up error out of a host's log. */
class ProductionLogger extends ConsoleLogger {
  constructor() {
    super({ json: true });
  }

  override log(message: unknown, ...rest: unknown[]) {
    if (!['InstanceLoader', 'RoutesResolver', 'RouterExplorer'].includes(String(rest.at(-1)))) super.log(message, ...rest);
  }
}

/** Builds the app without listening, so tests run exactly what production runs. */
export async function createApp() {
  const production = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: process.env.NODE_ENV === 'test' ? ['error', 'warn'] : production ? new ProductionLogger() : new ConsoleLogger(),
  });
  const env = app.get<Env>(ENV);
  // One reverse proxy in front in production, so the visitor's real address is used for limits and the audit log.
  if (production) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(requestContext);
  app.use('/api', crossSiteGuard(env.WEB_URL));
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();

  if (!production) {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Korè Enterprise API').setVersion('1').addCookieAuth('ke_session').build());
    SwaggerModule.setup('api/docs', app, doc);
  }
  app.get(RealtimeService).attach(app.getHttpServer() as Server);
  return { app, env };
}
