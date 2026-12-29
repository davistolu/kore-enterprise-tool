import type { Actor } from '../../common/context/request-context';
import { forbidden } from '../../common/errors';
import type { Prisma } from '../../generated/prisma/client';
import type { PermissionKey } from '../roles/permission-catalogue';

const NOBODY = '00000000-0000-0000-0000-000000000000';

/** Turns how far a permission reaches into a filter, so a list can never contain someone outside it. */
export function employeesWithin(actor: Actor, permission: PermissionKey): Prisma.EmployeeWhereInput {
  const organisationId = actor.organisationId;
  switch (actor.permissions.get(permission)) {
    case 'ALL':
      return { organisationId };
    case 'BRANCH':
      return { organisationId, OR: [{ branchId: actor.branchId ?? NOBODY }, { userId: actor.userId }] };
    case 'DEPARTMENT':
      return { organisationId, OR: [{ departmentId: actor.departmentId ?? NOBODY }, { userId: actor.userId }] };
    case 'OWN':
      return { organisationId, userId: actor.userId };
    default:
      throw forbidden();
  }
}
