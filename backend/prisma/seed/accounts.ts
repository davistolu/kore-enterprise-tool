import type { RoleKey } from '../../src/modules/roles/catalogue/types';

/** DEVELOPMENT ONLY. The seed refuses to run in production, and these addresses can't receive email. */
export const DEV_PASSWORD = 'Harvest-Lantern-42';

export interface SeedAccount {
  email: string;
  firstName: string;
  lastName: string;
  role: RoleKey;
  branch: string;
  department: string;
  /** Code of the department this person leads. */
  heads?: string;
  status?: 'INVITED' | 'SUSPENDED';
}

const at = (name: string) => `${name}@kore.example`;

export const ACCOUNTS: SeedAccount[] = [
  { email: at('admin'), firstName: 'Tobi', lastName: 'Adeyemi', role: 'super_admin', branch: 'LAG-HQ', department: 'IT', heads: 'IT' },
  { email: at('ceo'), firstName: 'Folake', lastName: 'Bankole', role: 'ceo', branch: 'LAG-HQ', department: 'EXEC', heads: 'EXEC' },
  { email: at('executive'), firstName: 'Ibrahim', lastName: 'Danjuma', role: 'executive', branch: 'ABJ', department: 'EXEC' },
  { email: at('hr.admin'), firstName: 'Ngozi', lastName: 'Eze', role: 'hr_admin', branch: 'LAG-HQ', department: 'HR', heads: 'HR' },
  { email: at('hr.manager'), firstName: 'Samuel', lastName: 'Ojo', role: 'hr_manager', branch: 'LAG-HQ', department: 'HR' },
  { email: at('finance.admin'), firstName: 'Amina', lastName: 'Yusuf', role: 'finance_admin', branch: 'LAG-HQ', department: 'FIN', heads: 'FIN' },
  { email: at('finance.manager'), firstName: 'Chidi', lastName: 'Nwosu', role: 'finance_manager', branch: 'LAG-HQ', department: 'FIN' },
  { email: at('operations'), firstName: 'Kunle', lastName: 'Afolabi', role: 'operations_manager', branch: 'LAG-HQ', department: 'OPS', heads: 'OPS' },
  { email: at('manager'), firstName: 'Halima', lastName: 'Sani', role: 'department_manager', branch: 'KAN', department: 'FIELD', heads: 'FIELD' },
  { email: at('it.admin'), firstName: 'Emeka', lastName: 'Okafor', role: 'it_admin', branch: 'LAG-HQ', department: 'IT' },
  { email: at('recruiter'), firstName: 'Zainab', lastName: 'Lawal', role: 'recruitment_officer', branch: 'LAG-HQ', department: 'HR' },
  { email: at('procurement'), firstName: 'Dele', lastName: 'Akinola', role: 'procurement_officer', branch: 'LAG-HQ', department: 'PROC', heads: 'PROC' },
  { email: at('employee'), firstName: 'Blessing', lastName: 'Udoh', role: 'employee', branch: 'KAN', department: 'FIELD' },
  { email: at('new.starter'), firstName: 'Musa', lastName: 'Garba', role: 'employee', branch: 'ABJ', department: 'OPS', status: 'INVITED' },
  { email: at('former'), firstName: 'Peter', lastName: 'Obaseki', role: 'employee', branch: 'LAG-HQ', department: 'OPS', status: 'SUSPENDED' },
];
