import type { ReactNode } from 'react';
import { useCan } from '@/hooks/use-session';
import type { Permission } from '@/types/permissions';

/** Shows its children only to people with one of the permissions. */
export function Can({ permission, children }: { permission: Permission | Permission[]; children: ReactNode }) {
  const can = useCan();
  return can(...[permission].flat()) ? children : null;
}
