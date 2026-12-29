import 'dotenv/config';
import { parseArgs } from 'node:util';
import { databaseOptions } from './database/adapter';
import { newToken, sha256 } from './common/utils/crypto';
import { loadEnv } from './config/env';
import type { Db } from './database/prisma.service';
import { PrismaClient } from './generated/prisma/client';
import { addLeaveDefaults } from './modules/leave/leave-defaults';
import { addBusinessDefaults } from './modules/organisation/business-defaults';
import { syncPermissions } from './modules/roles/role-sync';

const DAY = 86_400_000;

/**
 * First run on a real server: creates the organisation and its first Super Administrator, and prints a one-time link to
 * choose a password. Run again with the same email, it prints a new link for as long as no password has been chosen.
 */
async function main() {
  const { values: v } = parseArgs({ options: { organisation: { type: 'string' }, email: { type: 'string' }, 'first-name': { type: 'string' }, 'last-name': { type: 'string' } } });
  if (!v.organisation || !v.email?.includes('@') || !v['first-name'] || !v['last-name']) {
    throw new Error('Usage: node dist/setup.js --organisation "Name" --email you@company.com --first-name Ada --last-name Obi');
  }
  const env = loadEnv();
  const { hostname } = new URL(env.DATABASE_URL);
  const email = v.email.toLowerCase();
  const db = new PrismaClient(databaseOptions(env.DATABASE_URL));
  const token = newToken();
  const link = { kind: 'ACTIVATION' as const, tokenHash: sha256(token), expiresAt: new Date(Date.now() + DAY) };
  console.log(`Using the database at ${hostname}`);
  try {
    await db.$transaction(async (tx) => {
      const found = await tx.organisation.findMany({ select: { id: true, name: true } });
      if (found.length && (await renewLink(tx, email, link, hostname))) return;
      const organisationId = found.length ? await emptyCompany(tx, found, v.organisation as string) : (await tx.organisation.create({ data: { name: v.organisation as string } })).id;
      await syncPermissions(tx);
      if (!(await tx.leaveType.count({ where: { organisationId } }))) await addLeaveDefaults(tx, organisationId, new Date().getFullYear());
      if (!(await tx.approvalRule.count({ where: { organisationId } }))) await addBusinessDefaults(tx, organisationId);
      const role = await tx.role.findFirstOrThrow({ where: { organisationId, isLocked: true } });
      await tx.user.create({
        data: { organisationId, email, firstName: v['first-name'] as string, lastName: v['last-name'] as string, roles: { create: { roleId: role.id } }, tokens: { create: link } },
      });
      await tx.auditLog.create({
        data: { organisationId, actorName: 'Setup', action: 'organisation.created', targetType: 'organisation', targetId: organisationId, targetLabel: v.organisation as string, summary: found.length ? 'Added the first administrator' : 'Created the organisation' },
      });
    }, { timeout: 120_000 }); // Run from someone's own computer, so each of its many steps can be slow.
    console.log(`Done. Open this link within 24 hours to choose a password:\n${env.WEB_URL}/activate#${token}`);
  } finally {
    await db.$disconnect();
  }
}

/** For someone who lost the first link. Refuses once a password has been chosen. Answers false when there is no administrator at all. */
async function renewLink(tx: Db, email: string, link: { kind: 'ACTIVATION'; tokenHash: string; expiresAt: Date }, hostname: string): Promise<boolean> {
  const admins = await tx.user.findMany({ where: { roles: { some: { role: { isLocked: true } } } }, select: { id: true, organisationId: true, email: true, firstName: true, lastName: true, status: true } });
  if (!admins.length) return false;
  const admin = admins.find((a) => a.email === email);
  if (admin?.status === 'INVITED') {
    await tx.userToken.deleteMany({ where: { userId: admin.id, usedAt: null } });
    await tx.userToken.create({ data: { userId: admin.id, ...link } });
    const name = `${admin.firstName} ${admin.lastName}`;
    await tx.auditLog.create({ data: { organisationId: admin.organisationId, actorName: 'Setup', action: 'user.link_renewed', targetType: 'user', targetId: admin.id, targetLabel: name, summary: `Made a new activation link for ${name}` } });
    return true;
  }
  if (admin) throw new Error(`${email} is already the administrator here and has chosen a password. Sign in on the website.`);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname) ? ' This is the database on this computer. For the live one, set DATABASE_URL in this window first.' : '';
  throw new Error(`This database is already set up, and its administrator isn't ${email}.${local || ` It is ${admins.map((a) => a.email).join(', ')}.`}`);
}

/** A company that nobody can sign in to, such as one typed straight into the database. Only taken over when it is the only one and has no people. */
async function emptyCompany(tx: Db, found: { id: string; name: string }[], name: string): Promise<string> {
  const [accounts, employees] = [await tx.user.count(), await tx.employee.count()];
  const [only, ...others] = found;
  if (!only || others.length || accounts || employees) {
    throw new Error(`Nothing was changed. This database has no administrator, but it isn't empty: companies ${found.map((o) => `"${o.name}"`).join(', ')}, ${accounts} accounts, ${employees} employees.`);
  }
  console.log(`Found the company "${only.name}" with nobody in it. Adding the administrator to it${only.name === name ? '' : ` and naming it "${name}"`}.`);
  await tx.organisation.update({ where: { id: only.id }, data: { name } });
  return only.id;
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
