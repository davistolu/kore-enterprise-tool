import { Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { type Db, PrismaService } from '../../database/prisma.service';
import { databaseProblem } from '../../database/problem';
import type { AccessScope } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService, type Change } from '../audit-logs/audit.service';
import { covers } from './access-scope';
import { PERMISSIONS } from './permission-catalogue';
import { syncPermissions } from './role-sync';
import type { CreateRoleDto, GrantDto, UpdateRoleDto } from './roles.dto';

const SCOPE_LABEL: Record<AccessScope, string> = { OWN: 'own records', DEPARTMENT: 'their department', BRANCH: 'their branch', ALL: 'everyone' };

/** How long to wait before trying the permissions again. */
const RETRY_MS = 15_000;

@Injectable()
export class RolesService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('Roles');
  private retry?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  /** A database that is slow or away mustn't stop the server from starting, so this tries again until it works. */
  async onModuleInit() {
    try {
      await this.prisma.$transaction((tx) => syncPermissions(tx), { timeout: 30_000 });
    } catch (e) {
      if (this.stopped) return;
      this.log.error(`Permissions aren't up to date yet, trying again soon. ${databaseProblem(e)} (${(e as Error).message.trim()})`);
      this.retry = setTimeout(() => void this.onModuleInit(), RETRY_MS);
      this.retry.unref();
    }
  }

  onApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.retry);
  }

  list() {
    return this.prisma.role
      .findMany({
        where: { organisationId: RequestContext.actor().organisationId },
        select: { id: true, key: true, name: true, description: true, isLocked: true, updatedAt: true, _count: { select: { users: true, permissions: true } } },
        orderBy: [{ isLocked: 'desc' }, { name: 'asc' }],
      })
      .then((rows) => rows.map(({ _count, ...r }) => ({ ...r, userCount: _count.users, permissionCount: r.isLocked ? Object.keys(PERMISSIONS).length : _count.permissions })));
  }

  async get(id: string) {
    const role = await this.prisma.role.findFirst({
      where: { id, organisationId: RequestContext.actor().organisationId },
      include: { permissions: { select: { permissionKey: true, scope: true } }, _count: { select: { users: true } } },
    });
    if (!role) throw notFound('role');
    return {
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      isLocked: role.isLocked,
      userCount: role._count.users,
      permissions: role.permissions.map((p) => ({ key: p.permissionKey, scope: p.scope })),
    };
  }

  permissions() {
    return this.prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { key: 'asc' }] });
  }

  async create(dto: CreateRoleDto) {
    const { organisationId } = RequestContext.actor();
    const grants = this.checkGrants(dto.permissions);
    return this.prisma.$transaction(async (tx) => {
      await this.assertNameFree(tx, organisationId, dto.name);
      const role = await tx.role.create({
        data: { organisationId, key: await this.freeKey(tx, organisationId, dto.name), name: dto.name, description: dto.description, permissions: { create: grants.map((g) => ({ permissionKey: g.key, scope: g.scope })) } },
      });
      await this.audit.record(tx, { action: 'role.created', targetType: 'role', targetId: role.id, targetLabel: role.name, summary: `Created the role ${role.name}`, changes: this.grantChanges([], grants) });
      return { id: role.id };
    });
  }

  async update(id: string, dto: UpdateRoleDto) {
    const before = await this.get(id);
    if (before.isLocked) throw forbidden('The Super Administrator role can’t be changed.');
    const actor = RequestContext.actor();
    if (!actor.isSuperAdmin && (await this.prisma.userRole.count({ where: { userId: actor.userId, roleId: id } }))) throw forbidden('You can’t change a role you hold yourself.');
    const grants = dto.permissions && this.checkGrants(dto.permissions);
    return this.prisma.$transaction(async (tx) => {
      if (dto.name && dto.name !== before.name) await this.assertNameFree(tx, actor.organisationId, dto.name, id);
      await tx.role.update({ where: { id }, data: { name: dto.name, description: dto.description } });
      if (grants) {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        await tx.rolePermission.createMany({ data: grants.map((g) => ({ roleId: id, permissionKey: g.key, scope: g.scope })) });
      }
      const changes = [
        ...this.audit.diff({ Name: before.name, Description: before.description }, { Name: dto.name ?? before.name, Description: dto.description === undefined ? before.description : dto.description }),
        ...(grants ? this.grantChanges(before.permissions as GrantDto[], grants) : []),
      ];
      if (changes.length) {
        await this.audit.record(tx, { action: 'role.updated', targetType: 'role', targetId: id, targetLabel: dto.name ?? before.name, summary: `Changed the role ${dto.name ?? before.name}`, changes });
        await this.events.publish(tx, 'office.refresh', RequestContext.actor().organisationId, { kind: 'operator', ids: null });
      }
      return { id };
    });
  }

  async remove(id: string) {
    const role = await this.get(id);
    if (role.isLocked) throw forbidden('The Super Administrator role can’t be removed.');
    if (role.userCount) throw conflict(`${role.userCount} ${role.userCount === 1 ? 'person has' : 'people have'} this role. Move them to another role first.`);
    await this.prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { id } });
      await this.audit.record(tx, { action: 'role.deleted', targetType: 'role', targetId: id, targetLabel: role.name, summary: `Deleted the role ${role.name}` });
    });
  }

  /** No duplicates, scopes only where they mean something, and nothing the editor doesn't have themself. */
  private checkGrants(grants: GrantDto[]): GrantDto[] {
    if (new Set(grants.map((g) => g.key)).size !== grants.length) throw invalid('A permission is listed twice.');
    const clean = grants.map((g) => ({ key: g.key, scope: PERMISSIONS[g.key].scoped ? g.scope : ('ALL' as const) }));
    if (!covers(RequestContext.actor().permissions, new Map(clean.map((g) => [g.key, g.scope])))) throw forbidden('You can only give a role access that you have yourself.');
    return clean;
  }

  private grantChanges(before: GrantDto[], after: GrantDto[]): Change[] {
    const describe = (g: GrantDto) => (PERMISSIONS[g.key]?.scoped ? `Allowed for ${SCOPE_LABEL[g.scope]}` : 'Allowed');
    const flat = (list: GrantDto[]) => Object.fromEntries(list.map((g) => [PERMISSIONS[g.key]?.label ?? g.key, describe(g)]));
    return this.audit.diff(flat(before), flat(after));
  }

  private async assertNameFree(tx: Db, organisationId: string, name: string, exceptId?: string) {
    const taken = await tx.role.count({ where: { organisationId, name: { equals: name, mode: 'insensitive' }, id: { not: exceptId } } });
    if (taken) throw conflict('A role with this name already exists.', { name: 'This name is already used.' });
  }

  private async freeKey(tx: Db, organisationId: string, name: string) {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'role';
    for (let n = 0; ; n++) {
      const key = n ? `${base}_${n + 1}` : base;
      if (!(await tx.role.count({ where: { organisationId, key } }))) return key;
    }
  }
}
