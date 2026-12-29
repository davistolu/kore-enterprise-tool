import { EVERY_ROLE, type PermissionDef, to } from './types';

const own = to('OWN', ...EVERY_ROLE);
const team = to('DEPARTMENT', 'department_manager');

export const BUSINESS = {
  'approvals.manage': { module: 'Approvals', label: 'Set who approves what', sensitive: true, grants: to('ALL', 'ceo') },

  'recruitment.view': { module: 'Recruitment', label: 'See vacancies and applicants', scoped: true, description: 'People on an interview panel always see that applicant.', grants: { ...team, ...to('ALL', 'ceo', 'hr_admin', 'hr_manager', 'recruitment_officer') } },
  'recruitment.manage': { module: 'Recruitment', label: 'Run vacancies, applicants and interviews', grants: to('ALL', 'hr_admin', 'hr_manager', 'recruitment_officer') },
  'recruitment.pay': { module: 'Recruitment', label: 'See and make salary offers', sensitive: true, grants: to('ALL', 'ceo', 'hr_admin') },

  'reviews.view': { module: 'Appraisals', label: 'See appraisals', scoped: true, description: 'Reviewers always see the ones they write.', grants: { ...own, ...to('ALL', 'ceo', 'hr_admin', 'hr_manager') } },
  'reviews.manage': { module: 'Appraisals', label: 'Start appraisal rounds', grants: to('ALL', 'hr_admin', 'hr_manager') },
  'conduct.view': { module: 'Conduct and benefits', label: 'See conduct records and benefits', sensitive: true, scoped: true, grants: { ...own, ...to('ALL', 'hr_admin', 'hr_manager') } },
  'conduct.manage': { module: 'Conduct and benefits', label: 'Add conduct records and benefits', sensitive: true, grants: to('ALL', 'hr_admin') },

  'expenses.view': { module: 'Spending', label: 'See expenses', scoped: true, grants: { ...own, ...team, ...to('ALL', 'ceo', 'executive', 'finance_admin', 'finance_manager') } },
  'expenses.create': { module: 'Spending', label: 'Ask for money to be spent or paid back', grants: to('ALL', ...EVERY_ROLE) },
  'expenses.pay': { module: 'Spending', label: 'Record payments', description: 'Nobody can record payment of their own expense.', sensitive: true, grants: to('ALL', 'finance_admin') },
  'expenses.export': { module: 'Spending', label: 'Download expenses', scoped: true, grants: to('ALL', 'ceo', 'finance_admin', 'finance_manager') },
  'budgets.view': { module: 'Spending', label: 'See budgets', scoped: true, grants: { ...team, ...to('ALL', 'ceo', 'executive', 'finance_admin', 'finance_manager') } },
  'finance.manage': { module: 'Spending', label: 'Set budgets, categories, projects, regular payments and petty cash', sensitive: true, grants: to('ALL', 'finance_admin') },

  'purchases.view': { module: 'Purchasing', label: 'See purchase requests and orders', scoped: true, grants: { ...own, ...team, ...to('ALL', 'ceo', 'executive', 'finance_admin', 'finance_manager', 'procurement_officer', 'operations_manager') } },
  'purchases.request': { module: 'Purchasing', label: 'Ask for something to be bought', grants: to('ALL', ...EVERY_ROLE) },
  'purchases.order': { module: 'Purchasing', label: 'Record quotes and place orders', sensitive: true, grants: to('ALL', 'procurement_officer') },
  'purchases.receive': { module: 'Purchasing', label: 'Record deliveries', grants: to('ALL', 'procurement_officer', 'operations_manager') },
  'vendors.view': { module: 'Purchasing', label: 'See suppliers', grants: to('ALL', 'ceo', 'executive', 'finance_admin', 'finance_manager', 'procurement_officer', 'operations_manager') },
  'vendors.manage': { module: 'Purchasing', label: 'Add and edit suppliers', sensitive: true, grants: to('ALL', 'procurement_officer', 'finance_admin') },

  'payslips.view': { module: 'Payroll', label: 'See their own payslips', grants: to('OWN', ...EVERY_ROLE) },
  'payroll.view': { module: 'Payroll', label: 'See everyone’s pay', sensitive: true, grants: to('ALL', 'ceo', 'finance_admin') },
  'payroll.manage': { module: 'Payroll', label: 'Set salaries and prepare payroll', sensitive: true, grants: to('ALL', 'finance_admin') },
  'payroll.pay': { module: 'Payroll', label: 'Record that salaries were paid', sensitive: true, grants: to('ALL', 'finance_admin') },

  'documents.view': { module: 'Documents', label: 'Open shared documents', description: 'Confidential and restricted documents need more than this.', grants: to('ALL', ...EVERY_ROLE) },
  'documents.add': { module: 'Documents', label: 'Add documents', grants: to('ALL', ...EVERY_ROLE) },
  'documents.manage': { module: 'Documents', label: 'Manage folders and confidential documents', sensitive: true, grants: to('ALL', 'ceo', 'hr_admin') },
  'documents.restricted': { module: 'Documents', label: 'Open every restricted document', sensitive: true, grants: to('ALL', 'ceo') },

  'news.manage': { module: 'News and calendar', label: 'Post news, events and guides', grants: to('ALL', 'ceo', 'executive', 'hr_admin', 'hr_manager', 'operations_manager') },

  'assets.view': { module: 'Assets', label: 'See assets', scoped: true, grants: { ...own, ...team, ...to('ALL', 'ceo', 'finance_admin', 'finance_manager', 'procurement_officer', 'operations_manager', 'it_admin', 'hr_admin') } },
  'assets.manage': { module: 'Assets', label: 'Add, give out and retire assets', grants: to('ALL', 'operations_manager', 'it_admin') },
  'stock.view': { module: 'Stock', label: 'See stock', grants: to('ALL', 'ceo', 'finance_admin', 'finance_manager', 'procurement_officer', 'operations_manager') },
  'stock.move': { module: 'Stock', label: 'Receive, give out and count stock', grants: to('ALL', 'procurement_officer', 'operations_manager') },
  'stock.manage': { module: 'Stock', label: 'Set up stock items and stores', grants: to('ALL', 'operations_manager') },

  'tasks.view': { module: 'Tasks', label: 'See tasks', scoped: true, grants: { ...own, ...team, ...to('ALL', 'ceo', 'operations_manager') } },
  'tasks.create': { module: 'Tasks', label: 'Add tasks, requests and incidents', grants: to('ALL', ...EVERY_ROLE) },
  'tasks.manage': { module: 'Tasks', label: 'Change any task they can see, and set checklists', scoped: true, grants: { ...team, ...to('ALL', 'operations_manager') } },
  'vehicles.view': { module: 'Vehicles', label: 'See vehicles', grants: to('ALL', 'ceo', 'operations_manager', 'finance_admin') },
  'vehicles.manage': { module: 'Vehicles', label: 'Manage vehicles and their records', grants: to('ALL', 'operations_manager') },

  'reports.view': { module: 'Reports', label: 'Open reports', description: 'Each report also needs access to what is in it.', grants: to('ALL', 'ceo', 'executive', 'hr_admin', 'hr_manager', 'finance_admin', 'finance_manager', 'operations_manager', 'procurement_officer', 'recruitment_officer', 'department_manager') },
} as const satisfies Record<string, PermissionDef>;
