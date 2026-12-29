import { PrismaPg } from '@prisma/adapter-pg';

/** A database that has been asleep, or is in another country, can take a few seconds to pick up. */
export const CONNECT_MS = 15_000;

/**
 * Every connection uses UTC. The driver sends times without a zone, so PostgreSQL would otherwise read them
 * in the server's own zone. On a server set to Lagos time that makes every stored time an hour wrong.
 *
 * A host may pause the server halfway through a change. The time limit lets go of anything it was holding by then.
 */
export const postgresAdapter = (connectionString: string | undefined) =>
  new PrismaPg({ connectionString, connectionTimeoutMillis: CONNECT_MS, options: '-c TimeZone=UTC -c idle_in_transaction_session_timeout=60000' });

/** For every client. Prisma alone gives up on a change after 2 seconds of waiting to start, or 5 seconds of work. */
export const databaseOptions = (connectionString: string | undefined) => ({
  adapter: postgresAdapter(connectionString),
  transactionOptions: { maxWait: CONNECT_MS + 5_000, timeout: 20_000 },
});
