import { type PermissionDef, to } from './types';

export const OFFICES = {
  'offices.view': { module: 'Office servers', label: 'See office servers and devices', grants: to('ALL', 'ceo', 'it_admin', 'operations_manager') },
  'offices.manage': { module: 'Office servers', label: 'Add, connect and remove office servers', description: 'Also sets what each device is used for.', sensitive: true, grants: to('ALL', 'it_admin') },
  'offices.command': { module: 'Office servers', label: 'Send maintenance requests to office servers', sensitive: true, grants: to('ALL', 'it_admin') },
  'offices.review': { module: 'Office servers', label: 'Settle clashes between an office and the cloud', sensitive: true, grants: to('ALL', 'hr_admin', 'it_admin') },
  'local.view': { module: 'At the office', label: 'Use the office screens', description: 'Signs in at the office server, even when the internet is down.', scoped: true, grants: { ...to('BRANCH', 'operations_manager'), ...to('ALL', 'hr_admin', 'hr_manager', 'it_admin') } },
  'local.cards': { module: 'At the office', label: 'Register and block cards at the office', sensitive: true, scoped: true, grants: to('ALL', 'hr_admin', 'hr_manager') },
  'local.attendance': { module: 'At the office', label: 'Record attendance for someone', sensitive: true, scoped: true, grants: to('ALL', 'hr_admin', 'hr_manager') },
  'local.access': { module: 'At the office', label: 'Control doors at the office', sensitive: true, scoped: true, grants: to('ALL', 'it_admin') },
  'local.devices': { module: 'At the office', label: 'Manage devices at the office', scoped: true, grants: to('ALL', 'it_admin') },
} as const satisfies Record<string, PermissionDef>;
