import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Agent, World } from '../support/world';

let w: World;
let admin: Agent;
beforeAll(async () => {
  w = await World.create();
  admin = await w.as('super_admin');
});
afterAll(() => w.close());

let n = 0;
const code = () => `T-${++n}`;
const add = async (path: string, body: object) => (await admin.post(`/api/v1/${path}`).send(body).expect(201)).body as { id: string };
const company = () => add('companies', { name: 'Co', code: code(), kind: 'PARENT' });

describe('building the organisation', () => {
  it('creates, edits, archives and restores through every level', async () => {
    const c = await company();
    const b = await add('branches', { name: 'Kano', code: code(), companyId: c.id, country: 'Nigeria' });
    const l = await add('locations', { name: 'Floor 1', code: code(), branchId: b.id, kind: 'FLOOR' });
    await add('locations', { name: 'Room', code: code(), branchId: b.id, parentId: l.id, kind: 'OFFICE' });
    const d = await add('departments', { name: 'Finance', code: code(), companyId: c.id, branchId: b.id });
    const p = await add('positions', { title: 'Accountant', code: code(), departmentId: d.id });

    const blocked = await admin.post(`/api/v1/departments/${d.id}/archive`).expect(409);
    expect(blocked.body.error.message).toContain('1 position');
    await admin.post(`/api/v1/positions/${p.id}/archive`).expect(204);
    await admin.post(`/api/v1/departments/${d.id}/archive`).expect(204);
    await admin.patch(`/api/v1/departments/${d.id}`).send({ name: 'New' }).expect(409);
    await admin.post(`/api/v1/positions/${p.id}/restore`).expect(409);
    await admin.post(`/api/v1/departments/${d.id}/restore`).expect(204);
    await admin.post(`/api/v1/positions/${p.id}/restore`).expect(204);
    await admin.post(`/api/v1/branches/${b.id}/archive`).expect(409);
    await admin.post(`/api/v1/companies/${c.id}/archive`).expect(409);
  });

  it('explains a duplicate code next to the field', async () => {
    const c = await company();
    const same = code();
    await add('departments', { name: 'A', code: same, companyId: c.id });
    const res = await admin.post('/api/v1/departments').send({ name: 'B', code: same.toLowerCase(), companyId: c.id }).expect(409);
    expect(res.body.error.fields.code).toBeTruthy();
  });

  it('refuses a department inside itself', async () => {
    const c = await company();
    const a = await add('departments', { name: 'A', code: code(), companyId: c.id });
    const b = await add('departments', { name: 'B', code: code(), companyId: c.id, parentId: a.id });
    await admin.patch(`/api/v1/departments/${a.id}`).send({ parentId: b.id }).expect(422);
  });

  it('keeps one head office per company', async () => {
    const c = await company();
    const one = await add('branches', { name: '1', code: code(), companyId: c.id, country: 'Nigeria', isHeadOffice: true });
    await add('branches', { name: '2', code: code(), companyId: c.id, country: 'Nigeria', isHeadOffice: true });
    expect((await admin.get(`/api/v1/branches/${one.id}`)).body.isHeadOffice).toBe(false);
  });

  it('refuses links to another organisation', async () => {
    const other = await w.prisma.organisation.create({ data: { name: 'Other', companies: { create: { name: 'X', code: 'X1' } } }, include: { companies: true } });
    await admin.post('/api/v1/departments').send({ name: 'A', code: code(), companyId: other.companies[0].id }).expect(422);
  });

  it('pages, searches and sorts on the server', async () => {
    const c = await company();
    for (const name of ['Zeta', 'Alpha', 'Mid']) await add('departments', { name: `Paged ${name}`, code: code(), companyId: c.id });
    const get = (qs: string) => admin.get(`/api/v1/departments?${qs}`);
    const page = (await get('search=paged&sort=name:desc&pageSize=2').expect(200)).body;
    expect(page.data.map((d: { name: string }) => d.name)).toEqual(['Paged Zeta', 'Paged Mid']);
    expect(page.meta).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    await get('pageSize=5000').expect(422);
    await get('sort=secret:asc').expect(422);
  });

  it('downloads a CSV with the current filters', async () => {
    const res = await admin.get('/api/v1/departments/export?search=paged').expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.trim().split('\r\n')).toHaveLength(4);
  });
});

describe('search', () => {
  it('only covers what the person may see', async () => {
    await w.user('employee', { firstName: 'Findable' });
    const types = async (a: Agent) => ((await a.get('/api/v1/search?q=findable').expect(200)).body as { type: string }[]).map((h) => h.type);
    expect(await types(admin)).toEqual(['User accounts']);
    expect(await types(await w.as('employee'))).toEqual([]);
  });
});

describe('audit log', () => {
  it('records who changed what, from and to', async () => {
    const c = await company();
    const d = await add('departments', { name: 'Before', code: code(), companyId: c.id });
    await admin.patch(`/api/v1/departments/${d.id}`).send({ name: 'After' }).expect(200);
    const { data } = (await admin.get(`/api/v1/audit-logs?targetId=${d.id}`).expect(200)).body;
    expect(data[0]).toMatchObject({ action: 'department.updated', changes: [{ field: 'Name', from: 'Before', to: 'After' }] });
    expect(data[0].actorName).toMatch(/^Test /);
    expect(data[0].requestId).toBeTruthy();
  });

  it('writes nothing when nothing changed', async () => {
    const d = await add('departments', { name: 'Same', code: code(), companyId: (await company()).id });
    await admin.patch(`/api/v1/departments/${d.id}`).send({ name: 'Same' }).expect(200);
    expect(await w.prisma.auditLog.count({ where: { targetId: d.id } })).toBe(1);
  });

  it('can’t be changed, removed or emptied, even with database access', async () => {
    const row = await w.prisma.auditLog.findFirstOrThrow();
    await expect(w.prisma.auditLog.update({ where: { id: row.id }, data: { summary: 'x' } })).rejects.toThrow();
    await expect(w.prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
    await expect(w.prisma.$executeRawUnsafe('TRUNCATE audit_logs')).rejects.toThrow(/append-only/);
    await admin.delete(`/api/v1/audit-logs/${row.id}`).expect(404);
    await admin.patch(`/api/v1/audit-logs/${row.id}`).expect(404);
  });
});
