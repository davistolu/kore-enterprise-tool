import { BUSINESS } from './catalogue/business';
import { DOORS } from './catalogue/doors';
import { FOUNDATION } from './catalogue/foundation';
import { OFFICES } from './catalogue/offices';
import { PEOPLE } from './catalogue/people';
import type { PermissionDef, RoleKey } from './catalogue/types';

/** Every permission in the product. Each phase adds its own file and spreads it in here. */
const ALL = { ...FOUNDATION, ...PEOPLE, ...OFFICES, ...DOORS, ...BUSINESS };

export type PermissionKey = keyof typeof ALL;
export const PERMISSIONS: Record<PermissionKey, PermissionDef> = ALL;
export const PERMISSION_KEYS = Object.keys(ALL) as PermissionKey[];
export const isPermissionKey = (k: string): k is PermissionKey => Object.hasOwn(ALL, k);

export const BUILT_IN_ROLES: { key: RoleKey; name: string; description: string }[] = [
  { key: 'super_admin', name: 'Super Administrator', description: 'Full access to everything. Keep this to one or two people.' },
  { key: 'ceo', name: 'CEO', description: 'Sees the whole company and gives final approvals.' },
  { key: 'executive', name: 'Executive', description: 'Senior leaders who need company-wide figures.' },
  { key: 'hr_admin', name: 'HR Administrator', description: 'Runs employee records, leave, cards and accounts.' },
  { key: 'hr_manager', name: 'HR Manager', description: 'Manages employees, leave and appraisals.' },
  { key: 'finance_admin', name: 'Finance Administrator', description: 'Runs budgets, payments and payroll.' },
  { key: 'finance_manager', name: 'Finance Manager', description: 'Checks and approves spending.' },
  { key: 'operations_manager', name: 'Operations Manager', description: 'Runs assets, stock, vehicles and daily operations.' },
  { key: 'department_manager', name: 'Department Manager', description: 'Manages their own department.' },
  { key: 'it_admin', name: 'IT Administrator', description: 'Runs accounts, devices and settings.' },
  { key: 'recruitment_officer', name: 'Recruitment Officer', description: 'Runs vacancies, applicants and interviews.' },
  { key: 'procurement_officer', name: 'Procurement Officer', description: 'Runs suppliers and purchasing.' },
  { key: 'employee', name: 'Employee', description: 'Sees and manages their own records only.' },
];
