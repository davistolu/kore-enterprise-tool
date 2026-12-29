import 'dotenv/config';
import { parseArgs } from 'node:util';
import { postgresAdapter } from './database/adapter';
import { newToken, sha256 } from './common/utils/crypto';
import { loadEnv } from './config/env';
import { PrismaClient } from './generated/prisma/client';
import { addLeaveDefaults } from './modules/leave/leave-defaults';
import { addBusinessDefaults } from './modules/organisation/business-defaults';
import { syncPermissions } from './modules/roles/role-sync';

/** First run on a real server: creates the organisation and its first Super Administrator, and prints a one-time link to choose a password. */
async function main() {
  const { values: v } = parseArgs({ options: { organisation: { type: 'string' }, email: { type: 'string' }, 'first-name': { type: 'string' }, 'last-name': { type: 'string' } } });
  if (!v.organisation || !v.email?.includes('@') || !v['first-name'] || !v['last-name']) {
    throw new Error('Usage: node dist/setup.js --organisation "Name" --email you@company.com --first-name Ada --last-name Obi');
  }
  const env = loadEnv();
  const db = new PrismaClient({ adapter: postgresAdapter(env.DATABASE_URL) });
  const token = newToken();
  try {
    await db.$transaction(async (tx) => {
      if (await tx.organisation.count()) throw new Error('This server is already set up.');
      const org = await tx.organisation.create({ data: { name: v.organisation as string } });
      await syncPermissions(tx);
      await addLeaveDefaults(tx, org.id, new Date().getFullYear());
      await addBusinessDefaults(tx, org.id);
      const role = await tx.role.findFirstOrThrow({ where: { organisationId: org.id, isLocked: true } });
      await tx.user.create({
        data: {
          organisationId: org.id, email: (v.email as string).toLowerCase(), firstName: v['first-name'] as string, lastName: v['last-name'] as string,
          roles: { create: { roleId: role.id } },
          tokens: { create: { kind: 'ACTIVATION', tokenHash: sha256(token), expiresAt: new Date(Date.now() + 86_400_000) } },
        },
      });
      await tx.auditLog.create({ data: { organisationId: org.id, actorName: 'Setup', action: 'organisation.created', targetType: 'organisation', targetId: org.id, targetLabel: org.name, summary: 'Created the organisation' } });
    }, { timeout: 30_000 });
    console.log(`Done. Open this link within 24 hours to choose a password:\n${env.WEB_URL}/activate#${token}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
