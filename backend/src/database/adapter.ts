import { PrismaPg } from '@prisma/adapter-pg';

/**
 * Every connection uses UTC. The driver sends times without a zone, so PostgreSQL would otherwise read them
 * in the server's own zone. On a server set to Lagos time that makes every stored time an hour wrong.
 */
export const postgresAdapter = (connectionString: string | undefined) => new PrismaPg({ connectionString, options: '-c TimeZone=UTC' });
