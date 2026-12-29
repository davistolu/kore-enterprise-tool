import { EVERY_ROLE, type PermissionDef, to } from './types';

export const FOUNDATION = {
  'organisation.view': { module: 'Organisation', label: 'See the organisation', description: 'Companies, branches, locations, departments and positions.', grants: to('ALL', ...EVERY_ROLE) },
  'organisation.manage': { module: 'Organisation', label: 'Change companies, branches and locations', description: 'Also edits the organisation profile.', grants: to('ALL', 'ceo', 'it_admin') },
  'departments.manage': { module: 'Organisation', label: 'Change departments', grants: to('ALL', 'ceo', 'hr_admin') },
  'positions.manage': { module: 'Organisation', label: 'Change job positions', grants: to('ALL', 'hr_admin', 'hr_manager') },
  'organisation.export': { module: 'Organisation', label: 'Download organisation lists', grants: to('ALL', 'ceo', 'hr_admin', 'it_admin') },
  'users.view': { module: 'People with accounts', label: 'See user accounts', grants: to('ALL', 'ceo', 'hr_admin', 'it_admin') },
  'users.create': { module: 'People with accounts', label: 'Invite people', grants: to('ALL', 'hr_admin', 'it_admin') },
  'users.update': { module: 'People with accounts', label: 'Edit accounts and assign roles', description: 'A person can only hand out access they already have.', sensitive: true, grants: to('ALL', 'it_admin') },
  'users.suspend': { module: 'People with accounts', label: 'Suspend and reactivate accounts', sensitive: true, grants: to('ALL', 'hr_admin', 'it_admin') },
  'users.export': { module: 'People with accounts', label: 'Download the user list', grants: to('ALL', 'it_admin') },
  'roles.view': { module: 'Roles', label: 'See roles and permissions', grants: to('ALL', 'ceo', 'hr_admin', 'it_admin') },
  'roles.manage': { module: 'Roles', label: 'Create and change roles', sensitive: true },
  'audit.view': { module: 'Audit log', label: 'See the audit log', sensitive: true, grants: to('ALL', 'ceo', 'it_admin') },
  'audit.export': { module: 'Audit log', label: 'Download the audit log', sensitive: true, grants: to('ALL', 'ceo') },
} as const satisfies Record<string, PermissionDef>;
