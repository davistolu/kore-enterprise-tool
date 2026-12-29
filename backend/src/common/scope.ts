import type { Actor } from './context/request-context';
import { forbidden } from './errors';
import type { PermissionKey } from '../modules/roles/permission-catalogue';

const NOBODY = '00000000-0000-0000-0000-000000000000';

/**
 * Turns how far a permission reaches into a filter on any table. `own`, `department` and `branch` name the columns.
 * People always see what is theirs. A reach the table has no column for falls back to their own records.
 */
export function within(actor: Actor, permission: PermissionKey, c: { own: string; department?: string; branch?: string }) {
  const org = { organisationId: actor.organisationId };
  const own = { [c.own]: actor.userId };
  const scope = actor.permissions.get(permission);
  if (!scope) throw forbidden();
  if (scope === 'ALL') return org;
  if (scope === 'BRANCH' && c.branch) return { ...org, OR: [{ [c.branch]: actor.branchId ?? NOBODY }, own] };
  if (scope !== 'OWN' && c.department) return { ...org, OR: [{ [c.department]: actor.departmentId ?? NOBODY }, own] };
  return { ...org, ...own };
}
