import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '../../modules/roles/permission-catalogue';

export const ACCESS_KEY = 'access-rule';

export type AccessRule = { kind: 'public' } | { kind: 'any-user' } | { kind: 'permissions'; anyOf: PermissionKey[] };

/** Open to anyone, signed in or not. */
export const Public = () => SetMetadata(ACCESS_KEY, { kind: 'public' } satisfies AccessRule);

/** Open to any signed-in person. The handler must only touch that person's own data. */
export const AnyUser = () => SetMetadata(ACCESS_KEY, { kind: 'any-user' } satisfies AccessRule);

/** The person needs at least one of these. */
export const RequirePermissions = (...anyOf: PermissionKey[]) => SetMetadata(ACCESS_KEY, { kind: 'permissions', anyOf } satisfies AccessRule);
