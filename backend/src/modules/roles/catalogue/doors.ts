import { type PermissionDef, to } from './types';

export const DOORS = {
  'doors.view': { module: 'Doors', label: 'See doors and who used them', description: 'Includes when people came and went.', sensitive: true, grants: to('ALL', 'ceo', 'hr_admin', 'it_admin', 'operations_manager') },
  'doors.manage': { module: 'Doors', label: 'Add and edit doors, zones and hours', grants: to('ALL', 'it_admin') },
  'doors.grant': { module: 'Doors', label: 'Decide who can open which door', sensitive: true, grants: to('ALL', 'hr_admin', 'it_admin') },
  'doors.control': { module: 'Doors', label: 'Lock or open doors in an emergency', sensitive: true, grants: to('ALL', 'it_admin', 'operations_manager') },
} as const satisfies Record<string, PermissionDef>;
