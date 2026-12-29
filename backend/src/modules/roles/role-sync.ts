import type { Db } from '../../database/prisma.service';
import { BUILT_IN_ROLES, PERMISSIONS, PERMISSION_KEYS } from './permission-catalogue';

/**
 * Copies the catalogue into the database and creates any missing built-in role. Default grants are only
 * applied to permissions or roles that are new, so changes made by an administrator are never undone.
 */
export async function syncPermissions(tx: Db): Promise<void> {
  // Several servers can start at once. Only one syncs at a time.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(4100001)`;
  const known = new Set((await tx.permission.findMany({ select: { key: true } })).map((p) => p.key));
  for (const key of PERMISSION_KEYS) {
    const { module, label, description = null, sensitive = false, scoped = false } = PERMISSIONS[key];
    const data = { module, label, description, sensitive, scoped };
    await tx.permission.upsert({ where: { key }, create: { key, ...data }, update: data });
  }
  await tx.permission.deleteMany({ where: { key: { notIn: PERMISSION_KEYS } } });

  for (const org of await tx.organisation.findMany({ select: { id: true } })) {
    for (const def of BUILT_IN_ROLES) {
      const existing = await tx.role.findUnique({ where: { organisationId_key: { organisationId: org.id, key: def.key } }, select: { id: true } });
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
