import type { RecordKind } from '@kore/contracts';
import type { EmployeeStatus } from '../../generated/prisma/client';

/** Every event a module can publish, with its payload. Payloads carry IDs, never secrets. */
export interface DomainEvents {
  'user.password_reset_requested': { userId: string };
  'user.password_changed': { userId: string };
  'user.roles_changed': { userId: string; roles: string[] };
  'user.suspended': { userId: string };
  'employee.added': { employeeId: string };
  'employee.status_changed': { employeeId: string; from: EmployeeStatus; to: EmployeeStatus; reason: string | null };
  /** Something office servers keep a copy of has changed. Null means every record of that kind. */
  'office.refresh': { kind: RecordKind; ids: string[] | null };
}

export type EventType = keyof DomainEvents;
