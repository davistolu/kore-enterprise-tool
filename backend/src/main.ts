import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createApp } from './create-app';

async function main() {
  const { app, env } = await createApp();
  await app.listen(env.PORT);
  new Logger('Start').log(`API ready on port ${env.PORT}${env.NODE_ENV === 'production' ? '' : `, docs at http://localhost:${env.PORT}/api/docs`}`);
}

main().catch((e: Error & { code?: string }) => {
  const why = e.code === 'P2021' || e.code === 'P2022' ? 'The database is missing some tables. Run `pnpm db:deploy` in the backend folder with this DATABASE_URL.' : e.message.trim();
  console.error(`The backend couldn't start. ${why}`);
  // Hosts read the log through a pipe, which needs a moment to empty.
  setTimeout(() => process.exit(1), 250);
});
