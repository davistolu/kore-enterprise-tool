import { createHash } from 'node:crypto';
import type { AccessWindow, LocalPermission, RecordData, RecordKind } from '@kore/contracts';
import { DEFAULT_ATTENDANCE_RULES, LOCAL_PERMISSIONS } from '@kore/contracts';
import type { Db } from '../../database/prisma.service';
import type { OfficeServer, Prisma } from '../../generated/prisma/client';
import { mergePermissions } from '../roles/access-scope';

/**
 * Decides what an office holds, one kind of record at a time. Only what is listed here ever leaves the
 * cloud, so this file is the place to check what a stolen office computer could reveal.
 */
export interface Projection<K extends RecordKind> {
  /** Every record of this kind the office should hold, or just those among `ids`. */
  load(tx: Db, server: OfficeServer, ids: string[] | null): Promise<Map<string, RecordData<K>>>;
}

/** The same parts always give the same ID, so an unchanged permission is never sent twice. */
function idFrom(...parts: string[]): string {
  const h = createHash('sha256').update(parts.join('|')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const only = (ids: string[] | null) => (ids ? { in: ids } : undefined);

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Offices show the last four months of attendance, so they need leave and holidays from then on. */
const recent = () => new Date(Date.now() - 125 * 86_400_000);

/** Staff based at this office. */
const staffHere = (server: OfficeServer): Prisma.EmployeeWhereInput => ({ organisationId: server.organisationId, branchId: server.branchId });

export const PROJECTIONS: { [K in RecordKind]: Projection<K> } = {
  office: {
    async load(tx, s, ids) {
      if (ids && !ids.includes(s.branchId)) return new Map();
      const holidays = await tx.publicHoliday.findMany({ where: { organisationId: s.organisationId, day: { gte: recent() }, OR: [{ branchId: null }, { branchId: s.branchId }] }, orderBy: { day: 'asc' } });
      const b = await tx.branch.findUniqueOrThrow({ where: { id: s.branchId }, include: { organisation: true, attendanceRule: true } });
      return new Map([[b.id, { name: b.name, code: b.code, organisation: b.organisation.name, timeZone: b.organisation.timezone, repeatTapSeconds: b.attendanceRule?.repeatTapSeconds ?? DEFAULT_ATTENDANCE_RULES.repeatTapSeconds, forgottenAfterHours: b.attendanceRule?.forgottenAfterHours ?? DEFAULT_ATTENDANCE_RULES.forgottenAfterHours, holidays: holidays.map((h) => iso(h.day)) }]]);
    },
  },
  operator: {
    async load(tx, s, ids) {
      const users = await tx.user.findMany({ where: { id: only(ids), organisationId: s.organisationId, status: 'ACTIVE' }, include: { roles: { include: { role: { include: { permissions: true } } } } } });
      const out = new Map<string, RecordData<'operator'>>();
      for (const u of users) {
        const held = mergePermissions(u.roles.map((r) => r.role));
        const here = (k: string) => held.get(k) === 'ALL' || (held.get(k) === 'BRANCH' && u.branchId === s.branchId);
        const permissions = (Object.keys(LOCAL_PERMISSIONS) as LocalPermission[]).filter(here);
        if (permissions.includes('local.view')) out.set(u.id, { name: `${u.firstName} ${u.lastName}`, email: u.email, permissions, signInStamp: u.passwordChangedAt?.toISOString() ?? 'first' });
      }
      return out;
    },
  },
  shift: {
    async load(tx, s, ids) {
      const rows = await tx.shift.findMany({ where: { id: only(ids), organisationId: s.organisationId, status: 'ACTIVE' } });
      return new Map(rows.map((r) => [r.id, { name: r.name, start: r.start, end: r.end, breakMinutes: r.breakMinutes, days: r.days, lateAfterMinutes: r.lateAfterMinutes, earlyBeforeMinutes: r.earlyBeforeMinutes, overtimeAfterMinutes: r.overtimeAfterMinutes }]));
    },
  },
  employee: {
    async load(tx, s, ids) {
      const rows = await tx.employee.findMany({ where: { AND: [{ id: only(ids) }, staffHere(s), { status: { not: 'LEFT' } }] }, include: { department: true, position: true, leave: { where: { status: 'APPROVED', halfDay: false, to: { gte: recent() } }, select: { from: true, to: true }, orderBy: { from: 'asc' } } } });
      return new Map(
        rows.map((r) => [r.id, { staffNumber: r.staffNumber, name: `${r.firstName} ${r.lastName}`, department: r.department.name, position: r.position?.title ?? null, status: r.status === 'SUSPENDED' ? ('SUSPENDED' as const) : ('ACTIVE' as const), shiftId: r.shiftId, startsOn: iso(r.startDate), away: r.leave.map((l) => ({ from: iso(l.from), to: iso(l.to) })) }]),
      );
    },
  },
  card: {
    async load(tx, s, ids) {
      const rows = await tx.card.findMany({ where: { id: only(ids), organisationId: s.organisationId, status: { not: 'REVOKED' }, employee: staffHere(s) } });
      return new Map(rows.map((r) => [r.id, { uid: r.uid, technology: r.technology, status: r.status, employeeId: r.employeeId, validUntil: r.validUntil?.toISOString() ?? null }]));
    },
  },
  device: {
    async load(tx, s, ids) {
      const rows = await tx.device.findMany({ where: { id: only(ids), serverId: s.id }, include: { location: true } });
      return new Map(rows.map((r) => [r.id, { key: r.key, name: r.name, purpose: r.purpose, location: r.location?.name ?? null, doorId: null, enabled: r.enabled }]));
    },
  },
  door: {
    async load(tx, s, ids) {
      const rows = await tx.door.findMany({ where: { id: only(ids), branchId: s.branchId, status: 'ACTIVE' }, include: { location: true, controller: true } });
      return new Map(rows.map((r) => [r.id, { name: r.name, location: r.location?.name ?? null, needs: r.needs, mode: r.mode, modeReason: r.modeReason, controllerKey: r.controller?.serverId === s.id ? r.controller.key : null, controllerDoor: r.controllerDoor }]));
    },
  },
  /** Rules are worked out here into one line per person and door, so an office never has to know about departments or zones. */
  grant: {
    async load(tx, s) {
      const door = { branchId: s.branchId, status: 'ACTIVE' as const };
      const [rules, staff] = await Promise.all([
        tx.accessRule.findMany({ where: { organisationId: s.organisationId, endedAt: null, OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }], AND: [{ OR: [{ door }, { zone: { branchId: s.branchId, status: 'ACTIVE' } }] }] }, include: { hours: true, door: { select: { id: true } }, zone: { select: { doors: { where: door, select: { id: true } } } } } }),
        tx.employee.findMany({ where: { ...staffHere(s), status: 'ACTIVE' }, select: { id: true, departmentId: true } }),
      ]);
      const out = new Map<string, RecordData<'grant'>>();
      for (const r of rules) {
        const doors = r.zone?.doors ?? (r.door ? [r.door] : []);
        const windows = (r.hours?.windows ?? []) as unknown as AccessWindow[];
        for (const e of staff) if (r.employeeId ? e.id === r.employeeId : e.departmentId === r.departmentId)
          for (const d of doors) out.set(idFrom(r.id, e.id, d.id), { employeeId: e.id, doorId: d.id, windows, validFrom: r.validFrom?.toISOString() ?? null, validUntil: r.validUntil?.toISOString() ?? null });
      }
      return out;
    },
  },
  /** Only jobs still to be done. Once finished or cancelled, the office forgets them. */
  printJob: {
    async load(tx, s, ids) {
      const rows = await tx.printJob.findMany({ where: { id: only(ids), status: { in: ['PENDING', 'PROCESSING'] }, device: { serverId: s.id } }, include: { device: true, idCard: true } });
      return new Map(rows.map((r) => [r.id, { deviceKey: r.device.key, title: `ID card for ${r.idCard.name}`, copies: r.copies, sides: r.sides as RecordData<'printJob'>['sides'] }]));
    },
  },
};
