import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { toCsv } from '../../common/utils/csv';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { AccountEmails } from '../auth/account-emails';
import { SessionService } from '../auth/session.service';
import { covers, mergePermissions } from '../roles/access-scope';
import type { CreateUserDto, UpdateUserDto, UserQueryDto } from './users.dto';

const SELECT = {
  id: true, email: true, firstName: true, lastName: true, phone: true, status: true, suspendedReason: true, mfaEnabled: true, lastSignInAt: true, lockedUntil: true, createdAt: true,
  branch: { select: { id: true, name: true } },
  department: { select: { id: true, name: true } },
  roles: { select: { role: { select: { id: true, name: true, isLocked: true } } }, orderBy: { role: { name: 'asc' } } },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof SELECT }>;
const view = (u: UserRow) => ({ ...u, roles: u.roles.map((r) => r.role) });
type UserView = ReturnType<typeof view>;
const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly sessions: SessionService,
    private readonly links: AccountEmails,
  ) {}

  async list(q: UserQueryDto) {
    const where = this.where(q);
    const order = orderBy<Prisma.UserOrderByWithRelationInput>(
      q.sort,
      { name: (d) => ({ firstName: d }), email: (d) => ({ email: d }), status: (d) => ({ status: d }), lastSignInAt: (d) => ({ lastSignInAt: { sort: d, nulls: 'last' } }), createdAt: (d) => ({ createdAt: d }) },
      'name:asc',
    );
    const page = await paginate(q, (p) => this.prisma.user.findMany({ where, select: SELECT, orderBy: order, ...p }), () => this.prisma.user.count({ where }));
    return { ...page, data: page.data.map(view) };
  }

  /** Names only, for pickers such as "head of department". */
  async colleagues(search?: string | null) {
    const rows = await this.prisma.user.findMany({ where: { organisationId: RequestContext.actor().organisationId, status: 'ACTIVE', ...this.searchFilter(search) }, select: { id: true, firstName: true, lastName: true, department: { select: { name: true } } }, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }], take: 30 });
    return rows.map((u) => ({ id: u.id, name: fullName(u), detail: u.department?.name ?? null }));
  }

  options(search?: string | null) {
    return this.prisma.user
      .findMany({
        where: { organisationId: RequestContext.actor().organisationId, status: { not: 'SUSPENDED' }, ...this.searchFilter(search) },
        select: { id: true, firstName: true, lastName: true, email: true },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        take: 20,
      })
      .then((rows) => rows.map((u) => ({ id: u.id, name: fullName(u), detail: u.email })));
  }

  async get(id: string, db: Db = this.prisma): Promise<UserView> {
    const user = await db.user.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId }, select: SELECT });
    if (!user) throw notFound('person');
    return view(user);
  }

  async export(q: UserQueryDto) {
    const rows = (await this.prisma.user.findMany({ where: this.where(q), select: SELECT, orderBy: { firstName: 'asc' }, take: 10_000 })).map(view);
    await this.audit.record(this.prisma, { action: 'user.exported', targetType: 'user', summary: `Downloaded a list of ${rows.length} accounts` });
    return toCsv(rows, [
      { header: 'Name', value: fullName },
      { header: 'Email', value: (u) => u.email },
      { header: 'Status', value: (u) => u.status },
      { header: 'Roles', value: (u) => u.roles.map((r) => r.name).join('; ') },
      { header: 'Department', value: (u) => u.department?.name },
      { header: 'Branch', value: (u) => u.branch?.name },
      { header: 'Two-step sign-in', value: (u) => (u.mfaEnabled ? 'On' : 'Off') },
      { header: 'Last signed in', value: (u) => u.lastSignInAt },
    ]);
  }

  async create(dto: CreateUserDto) {
    const { organisationId, userId } = RequestContext.actor();
    if (await this.prisma.user.count({ where: { email: dto.email } })) throw conflict('Someone already has an account with this email.', { email: 'This email is already used.' });
    const { roleIds, ...details } = dto;
    return this.prisma.$transaction(async (tx) => {
      await this.checkPlace(tx, dto);
      const roles = await this.checkRoles(tx, roleIds);
      const user = await tx.user.create({ data: { ...details, organisationId, roles: { create: roleIds.map((roleId) => ({ roleId, assignedById: userId })) } }, select: { id: true } });
      await this.audit.record(tx, { action: 'user.invited', targetType: 'user', targetId: user.id, targetLabel: fullName(dto), summary: `Invited ${fullName(dto)}`, changes: this.audit.diff({}, { Email: dto.email, Roles: roles.map((r) => r.name).join(', ') }) });
      return { ...user, link: await this.links.linkFor(tx, user.id, true) };
    });
  }

  async update(id: string, dto: UpdateUserDto) {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, tx);
      await this.assertMayManage(tx, before);
      if (dto.email && dto.email !== before.email) {
        // Whoever controls the email address can reset the password, so this needs at least the same access as the account.
        await this.assertOutranks(tx, before);
        if (await tx.user.count({ where: { email: dto.email } })) throw conflict('Someone already has an account with this email.', { email: 'This email is already used.' });
      }
      await this.checkPlace(tx, dto);
      await tx.user.update({ where: { id }, data: dto });
      const after = await this.get(id, tx);
      const flat = (u: UserView) => ({ 'First name': u.firstName, 'Last name': u.lastName, Email: u.email, Phone: u.phone, Branch: u.branch?.name, Department: u.department?.name });
      const changes = this.audit.diff(flat(before), flat(after));
      if (!changes.length) return;
      await this.audit.record(tx, { action: 'user.updated', targetType: 'user', targetId: id, targetLabel: fullName(after), summary: `Edited ${fullName(after)}’s account`, changes });
      await this.events.publish(tx, 'office.refresh', RequestContext.actor().organisationId, { kind: 'operator', ids: [id] });
    });
  }

  async setRoles(id: string, roleIds: string[]) {
    const actor = RequestContext.actor();
    if (id === actor.userId) throw forbidden('You can’t change your own roles.');
    await this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, tx);
      await this.assertOutranks(tx, before);
      const roles = await this.checkRoles(tx, roleIds);
      const losingSuper = before.roles.some((r) => r.isLocked) && !roles.some((r) => r.isLocked);
      if (losingSuper) await this.assertNotLastSuperAdmin(tx, id);
      const kept = new Set(roleIds);
      await tx.userRole.deleteMany({ where: { userId: id, roleId: { notIn: roleIds } } });
      const have = new Set(before.roles.map((r) => r.id));
      await tx.userRole.createMany({ data: [...kept].filter((r) => !have.has(r)).map((roleId) => ({ userId: id, roleId, assignedById: actor.userId })) });
      const names = roles.map((r) => r.name).sort();
      const changes = this.audit.diff({ Roles: before.roles.map((r) => r.name).sort().join(', ') }, { Roles: names.join(', ') });
      if (!changes.length) return;
      await this.audit.record(tx, { action: 'user.roles_changed', targetType: 'user', targetId: id, targetLabel: fullName(before), summary: `Changed ${fullName(before)}’s roles`, changes });
      await this.events.publish(tx, 'user.roles_changed', actor.organisationId, { userId: id, roles: names });
    });
  }

  async suspend(id: string, reason: string) {
    const actor = RequestContext.actor();
    if (id === actor.userId) throw forbidden('You can’t suspend your own account.');
    await this.prisma.$transaction(async (tx) => {
      const user = await this.get(id, tx);
      await this.assertMayManage(tx, user);
      if (user.status === 'SUSPENDED') throw conflict('This account is already suspended.');
      if (user.roles.some((r) => r.isLocked)) await this.assertNotLastSuperAdmin(tx, id);
      await tx.user.update({ where: { id }, data: { status: 'SUSPENDED', suspendedReason: reason } });
      await tx.userToken.deleteMany({ where: { userId: id, usedAt: null } });
      await this.sessions.revokeAll(tx, id, 'account suspended');
      await this.audit.record(tx, { action: 'user.suspended', targetType: 'user', targetId: id, targetLabel: fullName(user), summary: `Suspended ${fullName(user)}’s account`, changes: this.audit.diff({ Status: 'Active' }, { Status: 'Suspended', Reason: reason }) });
      await this.events.publish(tx, 'user.suspended', actor.organisationId, { userId: id });
    });
  }

  async reactivate(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const user = await this.get(id, tx);
      await this.assertMayManage(tx, user);
      if (user.status !== 'SUSPENDED') throw conflict('This account isn’t suspended.');
      const { passwordHash } = await tx.user.findUniqueOrThrow({ where: { id }, select: { passwordHash: true } });
      await tx.user.update({ where: { id }, data: { status: passwordHash ? 'ACTIVE' : 'INVITED', suspendedReason: null, failedSignIns: 0, lockedUntil: null } });
      await this.audit.record(tx, { action: 'user.reactivated', targetType: 'user', targetId: id, targetLabel: fullName(user), summary: `Reactivated ${fullName(user)}’s account` });
      await this.events.publish(tx, 'office.refresh', RequestContext.actor().organisationId, { kind: 'operator', ids: [id] });
    });
  }

  /** Makes a fresh invitation or password link to copy and pass on. Earlier ones stop working. */
  async makeLink(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const user = await this.get(id, tx);
      await this.assertMayManage(tx, user);
      // The link lets its holder in as this person, so nobody can make one for an account with more access than their own.
      await this.assertOutranks(tx, user);
      if (user.status === 'SUSPENDED') throw conflict('Reactivate this account first.');
      const invited = user.status === 'INVITED';
      await this.audit.record(tx, { action: invited ? 'user.invite_link_made' : 'user.reset_link_made', targetType: 'user', targetId: id, targetLabel: fullName(user), summary: `Made ${invited ? 'an invitation' : 'a password'} link for ${fullName(user)}` });
      return this.links.linkFor(tx, id, invited);
    });
  }

  async signOutEverywhere(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const user = await this.get(id, tx);
      await this.assertMayManage(tx, user);
      await this.sessions.revokeAll(tx, id, 'signed out by administrator');
      await this.audit.record(tx, { action: 'user.signed_out_everywhere', targetType: 'user', targetId: id, targetLabel: fullName(user), summary: `Signed ${fullName(user)} out of every device` });
    });
  }

  private where(q: UserQueryDto): Prisma.UserWhereInput {
    return {
      organisationId: RequestContext.actor().organisationId,
      status: q.status ?? undefined,
      branchId: q.branchId ?? undefined,
      departmentId: q.departmentId ?? undefined,
      ...(q.roleId && { roles: { some: { roleId: q.roleId } } }),
      ...this.searchFilter(q.search),
    };
  }

  /** Every word must match a name or the email, so "ada obi" finds Ada Obi. */
  private searchFilter(search?: string | null): Prisma.UserWhereInput {
    if (!search) return {};
    return { AND: search.split(/\s+/).map((w) => ({ OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { email: contains(w) }] })) };
  }

  private async checkPlace(tx: Db, dto: { branchId?: string | null; departmentId?: string | null }) {
    const { organisationId } = RequestContext.actor();
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, organisationId, status: 'ACTIVE' } }))) throw invalid('Choose a branch from the list.', { branchId: 'Choose a branch from the list.' });
    if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } }))) throw invalid('Choose a department from the list.', { departmentId: 'Choose a department from the list.' });
  }

  private async checkRoles(tx: Db, roleIds: string[]) {
    const actor = RequestContext.actor();
    const roles = await tx.role.findMany({ where: { id: { in: roleIds }, organisationId: actor.organisationId }, include: { permissions: true } });
    if (roles.length !== new Set(roleIds).size) throw invalid('Choose roles from the list.', { roleIds: 'Choose roles from the list.' });
    if (!actor.isSuperAdmin && !covers(actor.permissions, mergePermissions(roles))) throw forbidden('You can only give someone access that you have yourself.');
    return roles;
  }

  /** Only a Super Administrator can touch another Super Administrator. */
  private async assertMayManage(_tx: Db, target: UserView) {
    if (target.roles.some((r) => r.isLocked) && !RequestContext.actor().isSuperAdmin) throw forbidden('Only a Super Administrator can change this account.');
  }

  private async assertOutranks(tx: Db, target: UserView) {
    const actor = RequestContext.actor();
    if (actor.isSuperAdmin) return;
    const roles = await tx.role.findMany({ where: { users: { some: { userId: target.id } } }, include: { permissions: true } });
    if (!covers(actor.permissions, mergePermissions(roles))) throw forbidden('This person has access that you don’t, so someone more senior needs to do this.');
  }

  /** Locks the role row first so two administrators can't remove each other at the same moment. */
  private async assertNotLastSuperAdmin(tx: Db, userId: string) {
    const { organisationId } = RequestContext.actor();
    await tx.$queryRaw`SELECT id FROM roles WHERE organisation_id = ${organisationId}::uuid AND is_locked FOR UPDATE`;
    const others = await tx.user.count({ where: { organisationId, status: 'ACTIVE', id: { not: userId }, roles: { some: { role: { isLocked: true } } } } });
    if (!others) throw conflict('This is the only Super Administrator. Give someone else that role first.');
  }
}
