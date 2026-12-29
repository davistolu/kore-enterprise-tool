import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { conflict, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { toCsv } from '../../common/utils/csv';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Employee, EmployeeStatus, Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { AuditService } from '../audit-logs/audit.service';
import { chooseFromList } from '../organisation/structure';
import type { PermissionKey } from '../roles/permission-catalogue';
import { employeesWithin } from './employee-scope';
import type { CreateEmployeeDto, EmployeeQueryDto, PrivateDetailsDto, StatusChangeDto, UpdateEmployeeDto } from './employees.dto';

const NAME = { select: { id: true, firstName: true, lastName: true } } as const;
/** Work details only. Private fields are left out here and have their own route and permission. */
const WORK = {
  id: true, staffNumber: true, firstName: true, middleName: true, lastName: true, workEmail: true, workPhone: true, status: true, employmentType: true, startDate: true, endDate: true, createdAt: true,
  branch: { select: { id: true, name: true } }, department: { select: { id: true, name: true } }, position: { select: { id: true, title: true } }, manager: NAME, shift: { select: { id: true, name: true } },
  user: { select: { id: true, email: true, status: true } },
  cards: { where: { status: { not: 'REVOKED' } }, select: { id: true, status: true, technology: true } },
  photoAt: true, profileDoneAt: true,
  profileLinks: { where: { usedAt: null }, orderBy: { createdAt: 'desc' }, take: 1, select: { expiresAt: true } },
} satisfies Prisma.EmployeeSelect;
type View = Prisma.EmployeeGetPayload<{ select: typeof WORK }>;

const PRIVATE = { personalEmail: true, personalPhone: true, dateOfBirth: true, address: true, nextOfKinName: true, nextOfKinPhone: true, nextOfKinRelation: true } satisfies Prisma.EmployeeSelect;

/** Which changes of status are allowed. Someone who left can be taken on again, keeping their history. */
export const NEXT_STATUS: Record<EmployeeStatus, EmployeeStatus[]> = { ONBOARDING: ['ACTIVE', 'LEFT'], ACTIVE: ['SUSPENDED', 'LEFT'], SUSPENDED: ['ACTIVE', 'LEFT'], LEFT: ['ACTIVE'] };
const STATUS_WORDS: Record<EmployeeStatus, string> = { ONBOARDING: 'Starting soon', ACTIVE: 'Working', SUSPENDED: 'Suspended', LEFT: 'Left' };

const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;
const isoDay = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const describe = (e: View) => ({
  'First name': e.firstName, 'Middle name': e.middleName, 'Last name': e.lastName, 'Work email': e.workEmail, 'Work phone': e.workPhone, 'Type of employment': e.employmentType, 'Start date': isoDay(e.startDate),
  Branch: e.branch.name, Department: e.department.name, 'Job position': e.position?.title, Manager: e.manager && fullName(e.manager), Shift: e.shift?.name, Account: e.user?.email,
});

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  list(q: EmployeeQueryDto) {
    const where = this.where(q, 'employees.view');
    const order = orderBy<Prisma.EmployeeOrderByWithRelationInput>(q.sort, {
      name: (d) => ({ firstName: d }), staffNumber: (d) => ({ staffNumber: d }), startDate: (d) => ({ startDate: d }), branch: (d) => ({ branch: { name: d } }), department: (d) => ({ department: { name: d } }),
    }, 'name:asc');
    return paginate(q, (p) => this.prisma.employee.findMany({ where, select: WORK, orderBy: order, ...p }), () => this.prisma.employee.count({ where }));
  }

  /** Short list for pickers. */
  async options(search: string | null | undefined) {
    const rows = await this.prisma.employee.findMany({ where: { AND: [employeesWithin(RequestContext.actor(), 'employees.view'), { status: { not: 'LEFT' } }, this.matches(search)] }, select: { id: true, firstName: true, lastName: true, staffNumber: true }, orderBy: { firstName: 'asc' }, take: 30 });
    return rows.map((r) => ({ id: r.id, name: fullName(r), detail: r.staffNumber }));
  }

  async get(id: string, permission: PermissionKey = 'employees.view', db: Db = this.prisma): Promise<View & { nextStatuses: EmployeeStatus[] }> {
    const row = await db.employee.findFirst({ where: { AND: [{ id }, employeesWithin(RequestContext.actor(), permission)] }, select: WORK });
    if (!row) throw notFound('employee');
    return { ...row, nextStatuses: NEXT_STATUS[row.status] };
  }

  async history(id: string) {
    await this.get(id);
    return this.prisma.employeeStatusChange.findMany({ where: { employeeId: id }, orderBy: { createdAt: 'desc' } });
  }

  async privateDetails(id: string) {
    const row = await this.prisma.employee.findFirst({ where: { AND: [{ id }, employeesWithin(RequestContext.actor(), 'employees.view_private')] }, select: PRIVATE });
    if (!row) throw notFound('employee');
    return row;
  }

  async export(q: EmployeeQueryDto) {
    const rows = await this.prisma.employee.findMany({ where: this.where(q, 'employees.export'), select: WORK, orderBy: { staffNumber: 'asc' }, take: 20_000 });
    await this.audit.record(this.prisma, { action: 'employee.exported', targetType: 'employee', summary: `Downloaded a list of ${rows.length} employees` });
    return toCsv(rows, [
      { header: 'Staff number', value: (r) => r.staffNumber }, { header: 'First name', value: (r) => r.firstName }, { header: 'Last name', value: (r) => r.lastName }, { header: 'Work email', value: (r) => r.workEmail },
      { header: 'Branch', value: (r) => r.branch.name }, { header: 'Department', value: (r) => r.department.name }, { header: 'Job position', value: (r) => r.position?.title }, { header: 'Start date', value: (r) => isoDay(r.startDate) }, { header: 'Status', value: (r) => STATUS_WORDS[r.status] },
    ]);
  }

  create(dto: CreateEmployeeDto) {
    return this.prisma.$transaction((tx) => this.createIn(tx, dto));
  }

  /** For callers with their own transaction, such as hiring an applicant. */
  async createIn(tx: Db, dto: CreateEmployeeDto) {
    const { organisationId, name } = RequestContext.actor();
    await this.check(tx, dto);
    // One statement, so two people adding staff at the same moment never share a number.
    const org = await tx.organisation.update({ where: { id: organisationId }, data: { lastStaffNo: { increment: 1 } }, select: { staffPrefix: true, lastStaffNo: true } });
    const staffNumber = `${org.staffPrefix}-${String(org.lastStaffNo).padStart(4, '0')}`;
    const row = await tx.employee.create({ data: { ...dto, startDate: toDate(dto.startDate), organisationId, staffNumber, history: { create: { to: 'ONBOARDING', effectiveOn: toDate(dto.startDate), byName: name } } }, select: WORK });
    await this.audit.record(tx, { action: 'employee.created', targetType: 'employee', targetId: row.id, targetLabel: fullName(row), summary: `Added ${fullName(row)} as ${staffNumber}`, changes: this.audit.diff({}, describe(row)) });
    await this.events.publish(tx, 'employee.added', organisationId, { employeeId: row.id });
    await this.changed(tx, row.id);
    return { ...row, nextStatuses: NEXT_STATUS[row.status] };
  }

  update(id: string, dto: UpdateEmployeeDto) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.get(id, 'employees.update', tx);
      if (before.status === 'LEFT') throw conflict('This person has left. Take them on again before editing their record.');
      await this.check(tx, dto, id);
      const after = await tx.employee.update({ where: { id }, data: { ...dto, startDate: dto.startDate ? toDate(dto.startDate) : undefined }, select: WORK });
      const changes = this.audit.diff(describe(before), describe(after));
      if (changes.length) {
        await this.audit.record(tx, { action: 'employee.updated', targetType: 'employee', targetId: id, targetLabel: fullName(after), summary: `Edited ${fullName(after)}’s record`, changes });
        await this.changed(tx, id);
      }
      return { ...after, nextStatuses: NEXT_STATUS[after.status] };
    });
  }

  /** The audit log names the fields that changed, not their contents, because they are private. */
  async updatePrivate(id: string, dto: PrivateDetailsDto) {
    await this.prisma.$transaction(async (tx) => {
      const who = await this.get(id, 'employees.update', tx);
      const before = await tx.employee.findUniqueOrThrow({ where: { id }, select: PRIVATE });
      const data = { ...dto, dateOfBirth: dto.dateOfBirth === undefined ? undefined : dto.dateOfBirth && toDate(dto.dateOfBirth) };
      const after = await tx.employee.update({ where: { id }, data, select: PRIVATE });
      const changed = (Object.keys(PRIVATE) as (keyof typeof PRIVATE)[]).filter((k) => String(before[k]) !== String(after[k]));
      if (changed.length) await this.audit.record(tx, { action: 'employee.private_updated', targetType: 'employee', targetId: id, targetLabel: fullName(who), summary: `Edited ${fullName(who)}’s private details`, changes: changed.map((k) => ({ field: k, from: null, to: 'Changed' })) });
    });
  }

  changeStatus(id: string, dto: StatusChangeDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const who = await this.get(id, 'employees.view', tx);
      if (who.user?.id === actor.userId) throw conflict('You can’t change your own employment status.');
      if (!NEXT_STATUS[who.status].includes(dto.to)) throw conflict(`${fullName(who)} is “${STATUS_WORDS[who.status]}”, so this change isn’t possible.`);
      if ((dto.to === 'SUSPENDED' || dto.to === 'LEFT') && !dto.reason) throw invalid('Give a reason.', { reason: 'This is required.' });
      // The condition on the old status stops two people changing it at once.
      const { count } = await tx.employee.updateMany({ where: { id, status: who.status }, data: { status: dto.to, endDate: dto.to === 'LEFT' ? toDate(dto.effectiveOn) : null } });
      if (!count) throw conflict('Someone else just changed this. Reload and try again.');
      await tx.employeeStatusChange.create({ data: { employeeId: id, from: who.status, to: dto.to, reason: dto.reason, effectiveOn: toDate(dto.effectiveOn), byName: actor.name } });
      await this.audit.record(tx, { action: 'employee.status_changed', targetType: 'employee', targetId: id, targetLabel: fullName(who), summary: `Changed ${fullName(who)} to “${STATUS_WORDS[dto.to]}”`, changes: this.audit.diff({ Status: STATUS_WORDS[who.status] }, { Status: STATUS_WORDS[dto.to], Reason: dto.reason, 'Takes effect': dto.effectiveOn }) });
      await this.events.publish(tx, 'employee.status_changed', actor.organisationId, { employeeId: id, from: who.status, to: dto.to, reason: dto.reason ?? null });
      await this.changed(tx, id);
    });
  }

  /** Cards go along, because moving someone to another branch moves their card's office too. */
  private async changed(tx: Db, id: string) {
    const { organisationId } = RequestContext.actor();
    await this.events.publish(tx, 'office.refresh', organisationId, { kind: 'employee', ids: [id] });
    const cards = await tx.card.findMany({ where: { employeeId: id, status: { not: 'REVOKED' } }, select: { id: true } });
    if (cards.length) await this.events.publish(tx, 'office.refresh', organisationId, { kind: 'card', ids: cards.map((c) => c.id) });
  }

  private matches(search: string | null | undefined): Prisma.EmployeeWhereInput {
    return search ? { AND: search.split(/\s+/).map((w) => ({ OR: [{ firstName: contains(w) }, { middleName: contains(w) }, { lastName: contains(w) }, { staffNumber: contains(w) }, { workEmail: contains(w) }] })) } : {};
  }

  private where(q: EmployeeQueryDto, permission: PermissionKey): Prisma.EmployeeWhereInput {
    const live = { status: 'ACTIVE' as const };
    return {
      AND: [
        employeesWithin(RequestContext.actor(), permission), this.matches(q.search),
        { status: q.status ?? undefined, branchId: q.branchId ?? undefined, departmentId: q.departmentId ?? undefined, cards: q.card === 'yes' ? { some: live } : q.card === 'no' ? { none: live } : undefined },
      ],
    };
  }

  private async check(tx: Db, dto: UpdateEmployeeDto, id?: string) {
    const { organisationId } = RequestContext.actor();
    const active = { organisationId, status: 'ACTIVE' as const };
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, ...active } }))) throw chooseFromList('branchId', 'branch');
    if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, ...active } }))) throw chooseFromList('departmentId', 'department');
    if (dto.positionId && !(await tx.position.count({ where: { id: dto.positionId, ...active } }))) throw chooseFromList('positionId', 'position');
    if (dto.shiftId && !(await tx.shift.count({ where: { id: dto.shiftId, ...active } }))) throw chooseFromList('shiftId', 'shift');
    if (dto.managerId) {
      if (dto.managerId === id) throw invalid('Someone can’t be their own manager.', { managerId: 'Choose someone else.' });
      if (!(await tx.employee.count({ where: { id: dto.managerId, organisationId, status: { not: 'LEFT' } } }))) throw chooseFromList('managerId', 'manager');
      let at: Pick<Employee, 'managerId'> | null = { managerId: dto.managerId };
      for (let steps = 0; at?.managerId && id; at = await tx.employee.findUnique({ where: { id: at.managerId }, select: { managerId: true } })) {
        if (at.managerId === id || ++steps > 50) throw invalid('That person already reports to this one.', { managerId: 'Choose someone else.' });
      }
    }
    if (dto.userId) {
      const user = await tx.user.findFirst({ where: { id: dto.userId, organisationId }, select: { employee: { select: { id: true } } } });
      if (!user) throw chooseFromList('userId', 'account');
      if (user.employee && user.employee.id !== id) throw conflict('That account belongs to another employee.', { userId: 'Already linked to someone else.' });
    }
  }
}
