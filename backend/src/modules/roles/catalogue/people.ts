import { EVERY_ROLE, type PermissionDef, to } from './types';

export const PEOPLE = {
  'employees.view': { module: 'Employees', label: 'See employees', description: 'Name, job, department and work contact details.', scoped: true, grants: { ...to('OWN', ...EVERY_ROLE), ...to('DEPARTMENT', 'department_manager'), ...to('ALL', 'ceo', 'executive', 'hr_admin', 'hr_manager', 'operations_manager', 'it_admin', 'recruitment_officer') } },
  'employees.view_private': { module: 'Employees', label: 'See private employee details', description: 'Home contact details, date of birth and next of kin.', sensitive: true, scoped: true, grants: { ...to('OWN', ...EVERY_ROLE), ...to('ALL', 'hr_admin', 'hr_manager') } },
  'employees.create': { module: 'Employees', label: 'Add employees', grants: to('ALL', 'hr_admin', 'hr_manager') },
  'employees.update': { module: 'Employees', label: 'Edit employees', scoped: true, grants: to('ALL', 'hr_admin', 'hr_manager') },
  'employees.status': { module: 'Employees', label: 'Start, suspend and end employment', sensitive: true, grants: to('ALL', 'hr_admin') },
  'employees.export': { module: 'Employees', label: 'Download the employee list', sensitive: true, scoped: true, grants: to('ALL', 'hr_admin') },
  'cards.view': { module: 'Staff cards', label: 'See staff cards', scoped: true, grants: { ...to('OWN', ...EVERY_ROLE), ...to('ALL', 'hr_admin', 'hr_manager', 'it_admin') } },
  'cards.manage': { module: 'Staff cards', label: 'Give out, suspend and cancel cards, make and print ID cards', sensitive: true, grants: to('ALL', 'hr_admin', 'it_admin') },
  'attendance.view': { module: 'Attendance', label: 'See attendance', scoped: true, grants: { ...to('OWN', ...EVERY_ROLE), ...to('DEPARTMENT', 'department_manager'), ...to('ALL', 'ceo', 'hr_admin', 'hr_manager', 'operations_manager') } },
  'attendance.correct': { module: 'Attendance', label: 'Ask for a correction', scoped: true, grants: { ...to('OWN', ...EVERY_ROLE), ...to('DEPARTMENT', 'department_manager'), ...to('ALL', 'hr_admin', 'hr_manager') } },
  'attendance.approve': { module: 'Attendance', label: 'Approve corrections', description: 'Nobody can approve a correction to their own attendance.', sensitive: true, scoped: true, grants: { ...to('DEPARTMENT', 'department_manager'), ...to('ALL', 'hr_admin', 'hr_manager') } },
  'attendance.manage': { module: 'Attendance', label: 'Set shifts and attendance rules', grants: to('ALL', 'hr_admin', 'hr_manager') },
  'attendance.export': { module: 'Attendance', label: 'Download attendance reports', scoped: true, grants: to('ALL', 'hr_admin', 'hr_manager') },
  'leave.view': { module: 'Leave', label: 'See leave', scoped: true, description: 'Managers always see their own team.', grants: { ...to('OWN', ...EVERY_ROLE), ...to('DEPARTMENT', 'department_manager'), ...to('ALL', 'hr_admin', 'hr_manager', 'operations_manager') } },
  'leave.request': { module: 'Leave', label: 'Ask for leave', scoped: true, grants: { ...to('OWN', ...EVERY_ROLE), ...to('ALL', 'hr_admin', 'hr_manager') } },
  'leave.approve': { module: 'Leave', label: 'Approve leave', description: 'Managers can always answer their own team. Nobody can approve their own.', sensitive: true, scoped: true, grants: { ...to('DEPARTMENT', 'department_manager'), ...to('ALL', 'hr_admin', 'hr_manager') } },
  'leave.manage': { module: 'Leave', label: 'Set leave types, holidays and balances', sensitive: true, grants: to('ALL', 'hr_admin') },
  'leave.export': { module: 'Leave', label: 'Download leave', scoped: true, grants: to('ALL', 'hr_admin', 'hr_manager') },
} as const satisfies Record<string, PermissionDef>;
