import type { Db } from '../../src/database/prisma.service';
import type { LocationKind } from '../../src/generated/prisma/client';
import { hashPassword } from '../../src/modules/auth/password';
import { syncPermissions } from '../../src/modules/roles/role-sync';
import { ACCOUNTS, DEV_PASSWORD } from './accounts';

const BRANCHES = [
  { code: 'LAG-HQ', company: 'KORE', name: 'Lagos Head Office', address: '14 Marina Road, Lagos Island', city: 'Lagos', state: 'Lagos', phone: '+234 201 555 0100', isHeadOffice: true },
  { code: 'ABJ', company: 'KORE', name: 'Abuja Office', address: '7 Gana Street, Maitama', city: 'Abuja', state: 'FCT', phone: '+234 209 555 0110' },
  { code: 'KAN', company: 'KORE-AGRI', name: 'Kano Field Office', address: '22 Zaria Road', city: 'Kano', state: 'Kano', phone: '+234 206 555 0120', isHeadOffice: true },
  { code: 'IBD-WH', company: 'KORE-LOG', name: 'Ibadan Warehouse', address: 'Km 6, Lagos-Ibadan Expressway', city: 'Ibadan', state: 'Oyo', phone: '+234 202 555 0130', isHeadOffice: true },
];

const LOCATIONS: { code: string; branch: string; parent?: string; name: string; kind: LocationKind; isRestricted?: boolean }[] = [
  { code: 'HQ-ENT', branch: 'LAG-HQ', name: 'Main entrance', kind: 'ENTRANCE' },
  { code: 'HQ-F1', branch: 'LAG-HQ', name: 'First floor', kind: 'FLOOR' },
  { code: 'HQ-F2', branch: 'LAG-HQ', name: 'Second floor', kind: 'FLOOR' },
  { code: 'HQ-FIN', branch: 'LAG-HQ', parent: 'HQ-F1', name: 'Finance office', kind: 'OFFICE', isRestricted: true },
  { code: 'HQ-SRV', branch: 'LAG-HQ', parent: 'HQ-F1', name: 'Server room', kind: 'SERVER_ROOM', isRestricted: true },
  { code: 'HQ-REC', branch: 'LAG-HQ', parent: 'HQ-F1', name: 'Records room', kind: 'RECORDS_ROOM', isRestricted: true },
  { code: 'HQ-EXEC', branch: 'LAG-HQ', parent: 'HQ-F2', name: 'Executive office', kind: 'OFFICE', isRestricted: true },
  { code: 'HQ-MTG', branch: 'LAG-HQ', parent: 'HQ-F2', name: 'Baobab meeting room', kind: 'MEETING_ROOM' },
  { code: 'ABJ-OFF', branch: 'ABJ', name: 'Main office', kind: 'OFFICE' },
  { code: 'KAN-OFF', branch: 'KAN', name: 'Field team office', kind: 'OFFICE' },
  { code: 'KAN-STO', branch: 'KAN', name: 'Input store', kind: 'STORAGE', isRestricted: true },
  { code: 'IBD-A', branch: 'IBD-WH', name: 'Warehouse bay A', kind: 'STORAGE' },
  { code: 'IBD-B', branch: 'IBD-WH', name: 'Warehouse bay B', kind: 'STORAGE' },
];

const DEPARTMENTS = [
  { code: 'EXEC', name: 'Executive Office', company: 'KORE', branch: 'LAG-HQ' },
  { code: 'HR', name: 'Human Resources', company: 'KORE', branch: 'LAG-HQ', parent: 'EXEC' },
  { code: 'FIN', name: 'Finance', company: 'KORE', branch: 'LAG-HQ', parent: 'EXEC' },
  { code: 'PROC', name: 'Procurement', company: 'KORE', branch: 'LAG-HQ', parent: 'FIN' },
  { code: 'IT', name: 'Information Technology', company: 'KORE', branch: 'LAG-HQ', parent: 'EXEC' },
  { code: 'OPS', name: 'Operations', company: 'KORE', branch: 'LAG-HQ', parent: 'EXEC' },
  { code: 'FIELD', name: 'Farmer Services', company: 'KORE-AGRI', branch: 'KAN', parent: 'OPS' },
  { code: 'WH', name: 'Warehouse and Dispatch', company: 'KORE-LOG', branch: 'IBD-WH', parent: 'OPS' },
];

const POSITIONS: [department: string, code: string, title: string, grade: string][] = [
  ['EXEC', 'CEO', 'Chief Executive Officer', 'E1'], ['EXEC', 'COO', 'Chief Operating Officer', 'E1'], ['EXEC', 'EA', 'Executive Assistant', 'G5'],
  ['HR', 'HR-HEAD', 'Head of People', 'M2'], ['HR', 'HR-MGR', 'HR Manager', 'M1'], ['HR', 'HR-REC', 'Recruitment Officer', 'G6'],
  ['FIN', 'FIN-HEAD', 'Head of Finance', 'M2'], ['FIN', 'FIN-MGR', 'Finance Manager', 'M1'], ['FIN', 'FIN-ACC', 'Accountant', 'G6'],
  ['PROC', 'PROC-OFF', 'Procurement Officer', 'G6'],
  ['IT', 'IT-HEAD', 'Head of Technology', 'M2'], ['IT', 'IT-SYS', 'Systems Administrator', 'G7'], ['IT', 'IT-SUP', 'Support Engineer', 'G5'],
  ['OPS', 'OPS-MGR', 'Operations Manager', 'M1'], ['OPS', 'OPS-COR', 'Operations Coordinator', 'G5'], ['OPS', 'OPS-DRV', 'Company Driver', 'G3'],
  ['FIELD', 'FLD-MGR', 'Farmer Services Manager', 'M1'], ['FIELD', 'FLD-OFF', 'Field Officer', 'G4'], ['FIELD', 'FLD-AGR', 'Agronomist', 'G6'],
  ['WH', 'WH-SUP', 'Warehouse Supervisor', 'G6'], ['WH', 'WH-AST', 'Warehouse Assistant', 'G3'],
];

/** Fails loudly on a typo in the lists above. */
export function pick<T>(map: Map<string, T>, key: string): T {
  const v = map.get(key);
  if (v === undefined) throw new Error(`Seed data refers to "${key}", which doesn't exist.`);
  return v;
}

export async function seedFoundation(tx: Db) {
  const { id: organisationId } = await tx.organisation.create({
    data: { name: 'Korè', legalName: 'Korè Group Limited (sample data)', email: 'hello@kore.example', phone: '+234 201 555 0100', website: 'https://kore.example', address: '14 Marina Road, Lagos Island', city: 'Lagos', supportEmail: 'it.support@kore.example' },
  });
  await syncPermissions(tx);

  const companies = new Map<string, string>();
  for (const c of [
    { code: 'KORE', name: 'Korè Group Limited', kind: 'PARENT' as const, registrationNumber: 'SAMPLE-0001' },
    { code: 'KORE-AGRI', name: 'Korè Agriculture Limited', kind: 'SUBSIDIARY' as const, registrationNumber: 'SAMPLE-0002' },
    { code: 'KORE-LOG', name: 'Korè Logistics Limited', kind: 'SUBSIDIARY' as const, registrationNumber: 'SAMPLE-0003' },
  ]) {
    companies.set(c.code, (await tx.company.create({ data: { ...c, organisationId, parentId: c.kind === 'SUBSIDIARY' ? companies.get('KORE') : null } })).id);
  }
  const branches = new Map<string, string>();
  for (const { company, ...b } of BRANCHES) branches.set(b.code, (await tx.branch.create({ data: { ...b, organisationId, companyId: pick(companies, company) } })).id);
  const locations = new Map<string, string>();
  for (const { branch, parent, ...l } of LOCATIONS) locations.set(l.code, (await tx.location.create({ data: { ...l, organisationId, branchId: pick(branches, branch), parentId: parent ? pick(locations, parent) : null } })).id);
  const departments = new Map<string, string>();
  for (const { company, branch, parent, ...d } of DEPARTMENTS) departments.set(d.code, (await tx.department.create({ data: { ...d, organisationId, companyId: pick(companies, company), branchId: pick(branches, branch), parentId: parent ? pick(departments, parent) : null } })).id);
  for (const [dept, code, title, grade] of POSITIONS) await tx.position.create({ data: { organisationId, departmentId: pick(departments, dept), code, title, grade } });

  const roles = new Map((await tx.role.findMany({ where: { organisationId } })).map((r) => [r.key, r.id]));
  const passwordHash = await hashPassword(DEV_PASSWORD);
  for (const { role, branch, department, heads, status = 'ACTIVE', ...person } of ACCOUNTS) {
    const user = await tx.user.create({
      data: {
        ...person, organisationId, status, passwordHash: status === 'INVITED' ? null : passwordHash, suspendedReason: status === 'SUSPENDED' ? 'Left the company' : null,
        branchId: pick(branches, branch), departmentId: pick(departments, department), roles: { create: { roleId: pick(roles, role) } },
      },
    });
    if (heads) await tx.department.update({ where: { id: pick(departments, heads) }, data: { headUserId: user.id } });
  }
  await tx.auditLog.create({ data: { organisationId, actorName: 'Setup', action: 'organisation.created', targetType: 'organisation', targetId: organisationId, targetLabel: 'Korè', summary: 'Created the organisation with sample data' } });
}
