import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createApp } from './create-app';

async function main() {
  const { app, env } = await createApp();
  await app.listen(env.PORT);
  new Logger('Start').log(`API ready on port ${env.PORT}${env.NODE_ENV === 'production' ? '' : `, docs at http://localhost:${env.PORT}/api/docs`}`);
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
