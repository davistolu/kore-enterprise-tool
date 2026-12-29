import type { AccessScope } from '../../../generated/prisma/client';

export const ROLE_KEYS = [
  'super_admin', 'ceo', 'executive', 'hr_admin', 'hr_manager', 'finance_admin', 'finance_manager', 'operations_manager',
  'department_manager', 'it_admin', 'recruitment_officer', 'procurement_officer', 'employee',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export interface PermissionDef {
  module: string;
  label: string;
  description?: string;
  /** Shown with a warning in the role editor. */
  sensitive?: boolean;
  /** Can be limited to the person's own records, department or branch. */
  scoped?: boolean;
  /** Which built-in roles get this when it is first introduced. Super Administrator always has everything. */
  grants?: Partial<Record<Exclude<RoleKey, 'super_admin'>, AccessScope>>;
}

/** Grants the same scope to several roles. */
export const to = (scope: AccessScope, ...roles: Exclude<RoleKey, 'super_admin'>[]) => Object.fromEntries(roles.map((r) => [r, scope])) as PermissionDef['grants'];

export const EVERY_ROLE = ROLE_KEYS.filter((k): k is Exclude<RoleKey, 'super_admin'> => k !== 'super_admin');
