import type { Ref } from '@kore/ui/types/api';
import type { Permission, Scope } from './permissions';

export type { Page, RecordStatus, Ref } from '@kore/ui/types/api';

export interface Me {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  mfaEnabled: boolean;
  lastSignInAt: string | null;
  branch: Ref | null;
  department: Ref | null;
  organisation: Ref & { currency: string; timezone: string; supportEmail: string | null; phone: string | null };
  /** Their own staff record, if they have one. */
  employee: { id: string } | null;
  roles: Ref[];
  isSuperAdmin: boolean;
  permissions: Partial<Record<Permission, Scope>>;
}
