import 'dotenv/config';
import { postgresAdapter } from '../../src/database/adapter';
import type { Db } from '../../src/database/prisma.service';
import { PrismaClient } from '../../src/generated/prisma/client';
import { seedBusiness, seedDefaults } from './business';
import { seedFoundation } from './foundation';
import { seedLeave } from './leave';
import { seedPeople } from './people';

/** Each part runs once: `done` says whether its data is already there, so later phases can be added to an existing database. */
const PARTS: { name: string; done: (db: PrismaClient) => Promise<boolean>; run: (tx: Db) => Promise<void> }[] = [
  { name: 'Organisation, roles and accounts', done: async (db) => (await db.organisation.count()) > 0, run: seedFoundation },
  { name: 'Employees, shifts and sample attendance', done: async (db) => (await db.employee.count()) > 0, run: seedPeople },
  { name: 'Leave types, holidays and sample requests', done: async (db) => (await db.leaveType.count()) > 0, run: seedLeave },
  { name: 'Starting settings for hiring, spending, pay and approvals', done: async (db) => (await db.approvalRule.count()) > 0, run: seedDefaults },
];

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Sample data must never be loaded in production. Use "pnpm setup" instead.');
  const db = new PrismaClient({ adapter: postgresAdapter(process.env.DATABASE_URL) });
  try {
    for (const part of PARTS) {
      if (await part.done(db)) console.log(`${part.name}: already there`);
      else {
        await db.$transaction((tx) => part.run(tx), { timeout: 120_000 });
        console.log(`${part.name}: added`);
      }
    }
    if (await db.vendor.count()) console.log('Sample work for every module: already there');
    else {
      await seedBusiness();
      console.log('Sample work for every module: added');
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
