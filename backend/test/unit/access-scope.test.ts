import { describe, expect, it } from 'vitest';
import type { AccessScope } from '../../src/generated/prisma/client';
import { covers, mergePermissions } from '../../src/modules/roles/access-scope';
import { PERMISSION_KEYS } from '../../src/modules/roles/permission-catalogue';

const role = (p: Record<string, AccessScope>, isLocked = false) => ({ isLocked, permissions: Object.entries(p).map(([permissionKey, scope]) => ({ permissionKey, scope })) });

describe('mergePermissions', () => {
  it('keeps the widest scope when roles overlap', () => {
    const m = mergePermissions([role({ a: 'OWN', b: 'ALL' }), role({ a: 'DEPARTMENT', b: 'OWN' })]);
    expect(Object.fromEntries(m)).toEqual({ a: 'DEPARTMENT', b: 'ALL' });
  });
  it('gives a locked role every permission', () => {
    const m = mergePermissions([role({}, true)]);
    expect(m.size).toBe(PERMISSION_KEYS.length);
    expect(new Set(m.values())).toEqual(new Set(['ALL']));
  });
  it('gives nothing without roles', () => expect(mergePermissions([]).size).toBe(0));
});

describe('covers', () => {
  const held = new Map<string, AccessScope>([['a', 'DEPARTMENT']]);
  it('accepts the same or narrower access', () => {
    expect(covers(held, new Map([['a', 'DEPARTMENT']]))).toBe(true);
    expect(covers(held, new Map([['a', 'OWN']]))).toBe(true);
  });
  it('refuses wider or missing access', () => {
    expect(covers(held, new Map([['a', 'ALL']]))).toBe(false);
    expect(covers(held, new Map([['b', 'OWN']]))).toBe(false);
  });
});
