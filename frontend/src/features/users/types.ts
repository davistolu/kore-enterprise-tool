import type { Ref } from '@/types/api';
import type { Tone } from '@kore/ui/components/ui/display';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED';
  suspendedReason: string | null;
  mfaEnabled: boolean;
  lastSignInAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
  branch: Ref | null;
  department: Ref | null;
  roles: (Ref & { isLocked: boolean })[];
}
export const USER_STATUS: Record<User['status'], { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  INVITED: { label: 'Invited', tone: 'info' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
};
