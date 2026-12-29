import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createApp } from '../../src/create-app';
import { PrismaService } from '../../src/database/prisma.service';
import type { AccessScope } from '../../src/generated/prisma/client';
import { EventBus } from '../../src/infrastructure/events/event-bus';
import { JobRunner } from '../../src/infrastructure/jobs/job-runner';
import { type Mail, Mailer } from '../../src/infrastructure/mail/mailer';
import { hashPassword } from '../../src/modules/auth/password';
import type { RoleKey } from '../../src/modules/roles/catalogue/types';
import type { PermissionKey } from '../../src/modules/roles/permission-catalogue';
import { syncPermissions } from '../../src/modules/roles/role-sync';

export const PASSWORD = 'Copper-Meadow-17';
let hash: Promise<string> | undefined;

export type Agent = ReturnType<typeof request.agent>;

/** One running app plus one fresh organisation. */
export class World {
  readonly mails: Mail[] = [];
  organisationId: string;

  private constructor(
    readonly app: NestExpressApplication,
    readonly prisma: PrismaService,
  ) {}

  /** `listen` keeps the server open between requests, which lasting connections need. */
  static async create({ listen = false } = {}): Promise<World> {
    const { app } = await createApp();
    // Tests decide when events run, through settle(). The timer would race with them.
    Object.assign(app.get(JobRunner), { every: () => undefined, runSoon: () => undefined, finish: async () => undefined, catchUp: async () => undefined });
    if (listen) await app.listen(0, '127.0.0.1');
    else await app.init();
    const world = new World(app, app.get(PrismaService));
    app.get(Mailer).send = async (m: Mail) => void world.mails.push(m);
    const org = await world.prisma.organisation.create({ data: { name: 'Test Company' } });
    world.organisationId = org.id;
    await world.prisma.$transaction((tx) => syncPermissions(tx));
    return world;
  }

  /** A second copy of the API with the same data, as when a host runs several. */
  async copy(): Promise<World> {
    const { app } = await createApp();
    Object.assign(app.get(JobRunner), { every: () => undefined, runSoon: () => undefined, finish: async () => undefined, catchUp: async () => undefined });
    await app.listen(0, '127.0.0.1');
    const world = new World(app, app.get(PrismaService));
    world.organisationId = this.organisationId;
    return world;
  }

  close = () => this.app.close();

  /** Runs every waiting event now, instead of waiting for the timer. */
  settle = () => this.app.get(EventBus).dispatchPending();

  agent(): Agent {
    return request.agent(this.app.getHttpServer()).set('X-Requested-With', 'kore-enterprise') as Agent;
  }

  async user(role: RoleKey | Partial<Record<PermissionKey, AccessScope>>, extra: { firstName?: string; departmentId?: string; branchId?: string } = {}) {
    const tag = randomBytes(5).toString('hex');
    const roleId =
      typeof role === 'string'
        ? (await this.prisma.role.findUniqueOrThrow({ where: { organisationId_key: { organisationId: this.organisationId, key: role } } })).id
        : (await this.prisma.role.create({ data: { organisationId: this.organisationId, key: tag, name: `Role ${tag}`, permissions: { create: Object.entries(role).map(([permissionKey, scope]) => ({ permissionKey, scope })) } } })).id;
    return this.prisma.user.create({
      data: { organisationId: this.organisationId, email: `${tag}@test.example`, firstName: 'Test', lastName: tag, status: 'ACTIVE', passwordHash: await (hash ??= hashPassword(PASSWORD)), roles: { create: { roleId } }, ...extra },
    });
  }

  async signIn(email: string): Promise<Agent> {
    const agent = this.agent();
    await agent.post('/api/v1/auth/sign-in').send({ email, password: PASSWORD }).expect(200);
    return agent;
  }

  async as(role: Parameters<World['user']>[0], extra?: Parameters<World['user']>[1]) {
    return this.signIn((await this.user(role, extra)).email);
  }
}

/** The token in the link of the last email sent to this address. */
export function linkToken(mails: Mail[], to: string): string {
  const url = mails.filter((m) => m.to === to).at(-1)?.button?.url;
  if (!url) throw new Error(`No email with a link was sent to ${to}.`);
  return url.split('#')[1];
}
