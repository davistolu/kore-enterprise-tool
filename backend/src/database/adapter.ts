import { PrismaPg } from '@prisma/adapter-pg';

/**
 * Every connection uses UTC. The driver sends times without a zone, so PostgreSQL would otherwise read them
 * in the server's own zone. On a server set to Lagos time that makes every stored time an hour wrong.
 *
 * A host may pause the server halfway through a change. The time limit lets go of anything it was holding by then.
 */
export const postgresAdapter = (connectionString: string | undefined) => new PrismaPg({ connectionString, options: '-c TimeZone=UTC -c idle_in_transaction_session_timeout=60000' });
