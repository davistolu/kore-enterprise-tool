import { HttpStatus } from '@nestjs/common';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { databaseProblem } from '../../src/database/problem';
import { HealthController } from '../../src/modules/health/health.module';
import { syncPermissions } from '../../src/modules/roles/role-sync';
import { RolesService } from '../../src/modules/roles/roles.service';
import { World } from '../support/world';

let w: World;
beforeAll(async () => void (w = await World.create()));
afterAll(() => w.close());

class Undo extends Error {}

it('repairs the permissions and built-in roles, keeps what an administrator removed, and then writes nothing', async () => {
  const work = w.prisma.$transaction(async (tx) => {
    const role = await tx.role.findUniqueOrThrow({ where: { organisationId_key: { organisationId: w.organisationId, key: 'it_admin' } }, include: { permissions: true } });
    const [removed, lost] = role.permissions.map((p) => p.permissionKey).filter((k) => k !== 'users.view') as [string, string];
    await tx.rolePermission.deleteMany({ where: { roleId: role.id, permissionKey: removed } });
    await tx.permission.delete({ where: { key: lost } });
    await tx.permission.update({ where: { key: 'users.view' }, data: { label: 'Changed' } });
    await tx.permission.create({ data: { key: 'old.one', module: 'Old', label: 'Old' } });
    await tx.role.delete({ where: { organisationId_key: { organisationId: w.organisationId, key: 'employee' } } });

    await syncPermissions(tx);
    const keys = (await tx.rolePermission.findMany({ where: { roleId: role.id } })).map((p) => p.permissionKey);
    expect(keys).toContain(lost);
    expect(keys).not.toContain(removed);
    expect((await tx.permission.findUniqueOrThrow({ where: { key: 'users.view' } })).label).not.toBe('Changed');
    expect(await tx.permission.count({ where: { key: 'old.one' } })).toBe(0);
    expect(await tx.role.count({ where: { organisationId: w.organisationId, key: 'employee' } })).toBe(1);

    const writes = [vi.spyOn(tx.permission, 'createMany'), vi.spyOn(tx.permission, 'update'), vi.spyOn(tx.permission, 'deleteMany'), vi.spyOn(tx.role, 'create'), vi.spyOn(tx.rolePermission, 'createMany')];
    await syncPermissions(tx);
    for (const write of writes) expect(write).not.toHaveBeenCalled();
    throw new Undo();
  }, { timeout: 60_000 });
  await expect(work).rejects.toBeInstanceOf(Undo);
});

it('starts even when the database is away, and tries again', async () => {
  vi.useFakeTimers();
  try {
    const $transaction = vi.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(undefined);
    const roles = new RolesService({ $transaction } as never, {} as never, {} as never);
    Object.assign(roles, { log: { error: vi.fn() } });
    await roles.onModuleInit();
    expect($transaction).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect($transaction).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('says on the health page what is wrong with the database, without its address', async () => {
  await w.agent().get('/api/v1/health').expect(200, { status: 'ok' });
  const health = new HealthController({ permission: { findFirst: () => Promise.reject(Object.assign(new Error('x'), { code: 'P2021' })) } } as never, {} as never, {} as never);
  await expect(health.check()).rejects.toMatchObject({ status: HttpStatus.SERVICE_UNAVAILABLE, message: expect.stringContaining('missing some tables') as string });
  expect(databaseProblem(Object.assign(new Error('Authentication failed against the database server at db.example'), { code: 'P1000' }))).toBe('The database refused the name or password in DATABASE_URL.');
  expect(databaseProblem(new Error('connect ECONNREFUSED 10.0.0.1:5432'))).toBe('The database is not reachable.');
});
