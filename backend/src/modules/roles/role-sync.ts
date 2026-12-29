import type { Db } from '../../database/prisma.service';
import { BUILT_IN_ROLES, isPermissionKey, PERMISSIONS, PERMISSION_KEYS } from './permission-catalogue';

/**
 * Copies the catalogue into the database and creates any missing built-in role. Default grants are only
 * applied to permissions or roles that are new, so changes made by an administrator are never undone.
 */
export async function syncPermissions(tx: Db): Promise<void> {
  // Several servers can start at once. Only one syncs at a time.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(4100001)`;
  const known = new Map((await tx.permission.findMany()).map((p) => [p.key, p]));
  const wanted = PERMISSION_KEYS.map((key) => {
    const { module, label, description = null, sensitive = false, scoped = false } = PERMISSIONS[key];
    return { key, module, label, description, sensitive, scoped };
  });
  // This runs at every start and the database may be far away, so only differences are written.
  const missing = wanted.filter((p) => !known.has(p.key));
  if (missing.length) await tx.permission.createMany({ data: missing });
  for (const { key, ...data } of wanted) {
    const now = known.get(key);
    if (now && (Object.keys(data) as (keyof typeof data)[]).some((k) => now[k] !== data[k])) await tx.permission.update({ where: { key }, data });
  }
  const gone = [...known.keys()].filter((k) => !isPermissionKey(k));
  if (gone.length) await tx.permission.deleteMany({ where: { key: { in: gone } } });

  const roles = await tx.role.findMany({ where: { key: { in: BUILT_IN_ROLES.map((r) => r.key) } }, select: { id: true, key: true, organisationId: true } });
  const roleOf = new Map(roles.map((r) => [`${r.organisationId} ${r.key}`, r]));
  for (const org of await tx.organisation.findMany({ select: { id: true } })) {
    for (const def of BUILT_IN_ROLES) {
      const existing = roleOf.get(`${org.id} ${def.key}`);
      const role = existing ?? (await tx.role.create({ data: { organisationId: org.id, ...def, isLocked: def.key === 'super_admin' }, select: { id: true } }));
      if (def.key === 'super_admin') continue;
      const roleKey = def.key;
      const grants = PERMISSION_KEYS.filter((k) => !existing || !known.has(k)).flatMap((k) => {
        const scope = PERMISSIONS[k].grants?.[roleKey];
        return scope ? [{ roleId: role.id, permissionKey: k, scope }] : [];
      });
      if (grants.length) await tx.rolePermission.createMany({ data: grants, skipDuplicates: true });
    }
  }
}
