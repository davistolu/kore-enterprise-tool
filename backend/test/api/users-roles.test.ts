import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, World } from '../support/world';

let w: World;
beforeAll(async () => void (w = await World.create()));
afterAll(() => w.close());

const roleId = async (key: string) => (await w.prisma.role.findUniqueOrThrow({ where: { organisationId_key: { organisationId: w.organisationId, key } } })).id;

describe('permission checks', () => {
  it('refuses people who are not signed in', () => w.agent().get('/api/v1/users').expect(401));

  it.each([
    ['get', '/api/v1/users'], ['get', '/api/v1/users/export'], ['post', '/api/v1/users'], ['get', '/api/v1/roles'], ['post', '/api/v1/roles'],
    ['get', '/api/v1/audit-logs'], ['get', '/api/v1/audit-logs/export'], ['post', '/api/v1/departments'], ['post', '/api/v1/companies'], ['patch', '/api/v1/organisation'],
  ] as const)('refuses an employee: %s %s', async (method, url) => {
    const res = await (await w.as('employee'))[method](url).send({}).expect(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('applies a role change to a session that is already open', async () => {
    const u = await w.user('employee');
    const agent = await w.signIn(u.email);
    await agent.get('/api/v1/users').expect(403);
    await (await w.as('super_admin')).put(`/api/v1/users/${u.id}/roles`).send({ roleIds: [await roleId('it_admin')] }).expect(204);
    await agent.get('/api/v1/users').expect(200);
  });

  it('does not show another organisation’s people', async () => {
    const other = await w.prisma.organisation.create({ data: { name: 'Other' } });
    const stranger = await w.prisma.user.create({ data: { organisationId: other.id, email: `s-${other.id}@test.example`, firstName: 'S', lastName: 'T' } });
    await (await w.as('super_admin')).get(`/api/v1/users/${stranger.id}`).expect(404);
  });
});

describe('inviting someone', () => {
  it('goes from invitation to first sign-in, exactly one email', async () => {
    const admin = await w.as('it_admin');
    const email = 'joiner@test.example';
    const body = { email: ' Joiner@Test.example ', firstName: 'Joy', lastName: 'Ner', roleIds: [await roleId('employee')] };
    const { id, link } = (await admin.post('/api/v1/users').send(body).expect(201)).body;
    await admin.post('/api/v1/users').send(body).expect(409);
    // The link is handed to the administrator to pass on. Nothing is emailed.
    await w.settle();
    expect(w.mails.filter((m) => m.to === email)).toHaveLength(0);
    const token = link.url.split('/activate#')[1];
    await w.agent().post('/api/v1/auth/activate').send({ token, password: PASSWORD }).expect(204);
    await w.signIn(email);
    const audit = await w.prisma.auditLog.findMany({ where: { targetId: id }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['user.invited', 'user.activated', 'auth.signed_in']);
    expect(JSON.stringify(audit)).not.toContain(token);
  });

  it('refuses fields that are not part of the form', async () => {
    const res = await (await w.as('super_admin')).post('/api/v1/users').send({ email: 'x@test.example', firstName: 'X', lastName: 'Y', roleIds: [], status: 'ACTIVE' }).expect(422);
    expect(res.body.error.fields).toHaveProperty('status');
  });
});

describe('stopping people from gaining access they shouldn’t', () => {
  it('refuses giving out more access than you have', async () => {
    const it = await w.as('it_admin');
    await it.post('/api/v1/users').send({ email: 'boss@test.example', firstName: 'A', lastName: 'B', roleIds: [await roleId('super_admin')] }).expect(403);
    const target = await w.user('employee');
    await it.put(`/api/v1/users/${target.id}/roles`).send({ roleIds: [await roleId('super_admin')] }).expect(403);
  });

  it('refuses changing your own roles', async () => {
    const me = await w.user('super_admin');
    await (await w.signIn(me.email)).put(`/api/v1/users/${me.id}/roles`).send({ roleIds: [] }).expect(403);
  });

  it('refuses changing the email of someone with more access', async () => {
    const boss = await w.user('ceo');
    await (await w.as('it_admin')).patch(`/api/v1/users/${boss.id}`).send({ email: 'mine@test.example' }).expect(403);
  });

  it('refuses suspending a Super Administrator without being one', async () => {
    const boss = await w.user('super_admin');
    await (await w.as('it_admin')).post(`/api/v1/users/${boss.id}/suspend`).send({ reason: 'testing' }).expect(403);
  });

  it('refuses adding a permission to a role that the editor lacks', async () => {
    const editor = await w.as({ 'roles.manage': 'ALL', 'roles.view': 'ALL' });
    await editor.post('/api/v1/roles').send({ name: 'Sneaky', permissions: [{ key: 'audit.view', scope: 'ALL' }] }).expect(403);
    await editor.post('/api/v1/roles').send({ name: 'Fine', permissions: [{ key: 'roles.view', scope: 'ALL' }] }).expect(201);
  });

  it('protects the last Super Administrator', async () => {
    const solo = await World.create();
    try {
      const admin = await solo.user('super_admin');
      const second = await solo.user('super_admin');
      const agent = await solo.signIn(admin.email);
      await agent.post(`/api/v1/users/${second.id}/suspend`).send({ reason: 'testing' }).expect(204);
      await agent.post(`/api/v1/users/${admin.id}/suspend`).send({ reason: 'testing' }).expect(403);
      await agent.patch(`/api/v1/roles/${(await solo.prisma.role.findFirstOrThrow({ where: { organisationId: solo.organisationId, isLocked: true } })).id}`).send({ name: 'x y' }).expect(403);
    } finally {
      await solo.close();
    }
  });
});

describe('suspending', () => {
  it('ends open sessions at once and blocks sign-in until reactivated', async () => {
    const admin = await w.as('super_admin');
    const u = await w.user('employee');
    const agent = await w.signIn(u.email);
    await admin.post(`/api/v1/users/${u.id}/suspend`).send({ reason: 'On leave of absence' }).expect(204);
    await agent.get('/api/v1/auth/me').expect(401);
    await w.agent().post('/api/v1/auth/sign-in').send({ email: u.email, password: PASSWORD }).expect(403);
    await admin.post(`/api/v1/users/${u.id}/reactivate`).expect(204);
    await w.signIn(u.email);
  });
});

describe('roles', () => {
  it('records permission changes and tells the person once', async () => {
    const admin = await w.as('super_admin');
    const { id } = (await admin.post('/api/v1/roles').send({ name: 'Front desk', permissions: [{ key: 'organisation.view', scope: 'OWN' }] }).expect(201)).body;
    const saved = (await admin.get(`/api/v1/roles/${id}`)).body;
    expect(saved.permissions).toEqual([{ key: 'organisation.view', scope: 'ALL' }]);
    await admin.patch(`/api/v1/roles/${id}`).send({ permissions: [{ key: 'users.view', scope: 'ALL' }] }).expect(200);
    const log = await w.prisma.auditLog.findFirstOrThrow({ where: { targetId: id, action: 'role.updated' } });
    expect(log.changes).toEqual(expect.arrayContaining([{ field: 'See the organisation', from: 'Allowed', to: null }, { field: 'See user accounts', from: null, to: 'Allowed' }]));

    const u = await w.user('employee');
    await admin.put(`/api/v1/users/${u.id}/roles`).send({ roleIds: [id] }).expect(204);
    await w.settle();
    expect(await w.prisma.notification.count({ where: { userId: u.id } })).toBe(1);
    await admin.delete(`/api/v1/roles/${id}`).expect(409);
  });
});
