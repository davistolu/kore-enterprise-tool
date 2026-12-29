import type { AccessScope } from '../../generated/prisma/client';
import { PERMISSION_KEYS } from './permission-catalogue';

const RANK: Record<AccessScope, number> = { OWN: 0, DEPARTMENT: 1, BRANCH: 2, ALL: 3 };

interface GrantingRole {
  isLocked: boolean;
  permissions: { permissionKey: string; scope: AccessScope }[];
}

/** Combines roles, keeping the widest scope for each permission. A locked role grants everything. */
export function mergePermissions(roles: GrantingRole[]): Map<string, AccessScope> {
  const out = new Map<string, AccessScope>();
  if (roles.some((r) => r.isLocked)) {
    for (const k of PERMISSION_KEYS) out.set(k, 'ALL');
    return out;
  }
  for (const r of roles) {
    for (const p of r.permissions) {
      const held = out.get(p.permissionKey);
      if (!held || RANK[p.scope] > RANK[held]) out.set(p.permissionKey, p.scope);
    }
  }
  return out;
}

/** True when `held` includes everything in `wanted`, at the same scope or wider. Used to stop people giving out access they lack. */
export function covers(held: ReadonlyMap<string, AccessScope>, wanted: ReadonlyMap<string, AccessScope>): boolean {
  return [...wanted].every(([k, scope]) => {
    const h = held.get(k);
    return h !== undefined && RANK[h] >= RANK[scope];
  });
}
