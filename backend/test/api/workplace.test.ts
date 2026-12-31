import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addBusinessDefaults } from '../../src/modules/organisation/business-defaults';
import { DocumentsService } from '../../src/modules/documents/documents.module';
import { TasksService } from '../../src/modules/operations/operations.module';
import { approve, company, member } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let co: Awaited<ReturnType<typeof company>>, away: typeof co;
let staff: Awaited<ReturnType<typeof member>>, outsider: typeof staff, hr: Agent, ops: Agent;
beforeAll(async () => {
  w = await World.create();
  [co, away] = [await company(w), await company(w)];
  await addBusinessDefaults(w.prisma as never, w.organisationId);
  [staff, outsider, hr, ops] = [await member(w, co, 'Ada'), await member(w, away, 'Obi'), await w.as('hr_admin'), await w.as('operations_manager')];
});
afterAll(() => w.close());
const made = async (r: { expect: (n: number) => Promise<{ body: { id: string } }> }) => (await r.expect(201)).body.id;
const PDF = Buffer.from('%PDF-1.4 test');
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe('documents', () => {
  const add = (who: Agent, o: Record<string, string>, file: Buffer = PDF, name = 'file.pdf') => {
    const r = who.post('/api/v1/documents');
    for (const [k, v] of Object.entries({ title: 'Doc', classification: 'INTERNAL', ...o })) void r.field(k, v);
    return r.attach('file', file, name);
  };
  it('checks files, waits for approval, and lets only the right people open them', async () => {
    const policies = (await w.prisma.folder.findFirstOrThrow({ where: { organisationId: w.organisationId, name: 'Policies' } })).id;
    await add(staff.agent, { folderId: policies }, Buffer.from('MZ nope'), 'run.exe').expect(422);
    await add(staff.agent, { folderId: policies }, Buffer.from('MZ nope'), 'file.pdf').expect(422);
    const offered = await made(add(staff.agent, { folderId: policies, title: 'Handbook' }));
    await outsider.agent.get(`/api/v1/documents/${offered}`).expect(404);
    await approve(hr, offered);
    const file = await outsider.agent.get(`/api/v1/documents/${offered}/file?view=true`).expect(200);
    expect(file.headers['content-disposition']).toMatch(/^inline/);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    // Someone else's version could replace an approved document, so only document managers may add one here.
    await staff.agent.post(`/api/v1/documents/${offered}/versions`).attach('file', PDF, 'v2.pdf').expect(403);
    await hr.post(`/api/v1/documents/${offered}/versions`).attach('file', PDF, 'v2.pdf').expect(204);
    expect((await hr.get(`/api/v1/documents/${offered}`)).body).toMatchObject({ version: 2, opened: [{ byName: `Obi ${outsider.user.lastName}` }] });

    const dep = await made(hr.post('/api/v1/folders').send({ name: 'Team', departmentId: co.department.id }));
    const team = await made(add(staff.agent, { folderId: dep, classification: 'CONFIDENTIAL' }));
    await outsider.agent.get(`/api/v1/documents/${team}`).expect(404);
    await outsider.agent.get(`/api/v1/documents/${team}/file`).expect(404);
    expect((await outsider.agent.get('/api/v1/folders').expect(200)).body.some((f: { id: string }) => f.id === dep)).toBe(false);
    await staff.agent.post(`/api/v1/documents/${team}/shares`).send({ userId: outsider.user.id }).expect(204);
    await outsider.agent.get(`/api/v1/documents/${team}/file`).expect(200);

    // Restricted files in a person's folder are hidden from the person, and from other document managers.
    const secret = await made(add(hr, { employeeId: staff.id, classification: 'RESTRICTED', title: 'Case' }));
    const letter = await made(add(hr, { employeeId: staff.id, classification: 'CONFIDENTIAL', title: 'Contract' }));
    const mine = (await staff.agent.get(`/api/v1/documents?employeeId=${staff.id}`).expect(200)).body.data.map((d: { id: string }) => d.id);
    expect(mine).toEqual([letter]);
    await (await w.as('hr_admin')).get(`/api/v1/documents/${secret}`).expect(404);
    await add(outsider.agent, { employeeId: staff.id }).expect(403);
  });

  it('takes compressed files as documents, only ever as a download, and nowhere else', async () => {
    const folderId = (await w.prisma.folder.findFirstOrThrow({ where: { organisationId: w.organisationId, name: 'Policies' } })).id;
    const tar = Buffer.alloc(1024);
    tar.write('ustar', 257);
    const files: Record<string, Buffer> = {
      'Drawings.zip': Buffer.from('PK\x03\x04 and the rest', 'latin1'),
      'Drawings.RAR': Buffer.from('Rar!\x1a\x07\x01\x00', 'latin1'),
      'Drawings.7z': Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]),
      'Drawings.tar': tar,
      'Drawings.tar.gz': gzipSync(tar),
      'Drawings.tgz': gzipSync(tar),
    };
    for (const [name, body] of Object.entries(files)) {
      const id = await made(add(hr, { folderId, title: name }, body, name));
      const back = await hr.get(`/api/v1/documents/${id}/file?view=true`).expect(200);
      expect(back.headers['content-disposition']).toMatch(/^attachment/);
      expect((await hr.get(`/api/v1/documents/${id}`)).body).toMatchObject({ fileName: name, viewable: false });
      // The name alone is never trusted.
      expect((await add(hr, { folderId }, Buffer.from('MZ nope'), name).expect(422)).body.error.fields.file).toContain('damaged');
    }
    const id = await made(add(hr, { folderId }));
    await hr.post(`/api/v1/documents/${id}/versions`).attach('file', files['Drawings.zip'], 'v2.zip').expect(204);
    const task = await made(ops.post('/api/v1/tasks').send({ title: 'Files', kind: 'MAINTENANCE', priority: 'LOW', departmentId: co.department.id }));
    const refused = await ops.post('/api/v1/files').field('subject', 'task').field('subjectId', task).attach('file', files['Drawings.zip'], 'a.zip');
    expect(refused.status).toBe(422);
    expect(refused.body.error.fields.file).toContain('isn’t accepted');
  });

  it('reminds the owner once before a document runs out', async () => {
    const f = (await w.prisma.folder.findFirstOrThrow({ where: { organisationId: w.organisationId, name: 'Contracts' } })).id;
    await made(add(hr, { folderId: f, title: 'Lease', expiresOn: day(20) }));
    const s = w.app.get(DocumentsService);
    await s.remind();
    await s.remind();
    expect(await w.prisma.notification.count({ where: { title: 'Lease expires soon' } })).toBe(1);
  });
});

describe('news and calendar', () => {
  it('reaches only its audience, and records who confirmed', async () => {
    await staff.agent.post('/api/v1/news').send({ kind: 'NEWS', title: 'x', body: 'x', mustConfirm: false }).expect(403);
    const n = await made(hr.post('/api/v1/news').send({ kind: 'POLICY', title: 'Dress code', body: 'Smart.', mustConfirm: true, departmentId: co.department.id }));
    expect((await outsider.agent.get('/api/v1/news').expect(200)).body.data).toEqual([]);
    await outsider.agent.post(`/api/v1/news/${n}/confirm`).expect(404);
    await staff.agent.post(`/api/v1/news/${n}/confirm`).expect(204);
    await hr.patch(`/api/v1/news/${n}`).send({ body: 'Changed' }).expect(409);
    expect((await hr.get(`/api/v1/news/${n}/readers`)).body).toMatchObject([{ id: staff.user.id, confirmedAt: expect.any(String) }]);

    const at = { startsAt: `${day(3)}T09:00:00Z`, endsAt: `${day(3)}T10:00:00Z` };
    await staff.agent.post('/api/v1/calendar').send({ kind: 'EVENT', title: 'Party', ...at }).expect(403);
    const m = await made(staff.agent.post('/api/v1/calendar').send({ kind: 'MEETING', title: 'Plan', guests: [outsider.user.id], ...at }));
    const month = `/api/v1/calendar?from=${day(0)}&to=${day(10)}`;
    expect((await hr.get(month).expect(200)).body.entries).toEqual([]);
    await outsider.agent.post(`/api/v1/calendar/${m}/answer`).send({ coming: true }).expect(204);
    expect((await staff.agent.get(month)).body.entries[0].guests[0].coming).toBe(true);
  });
});

describe('assets, stock and tasks', () => {
  it('follows an asset from hand to hand, and asks for it back when its holder leaves', async () => {
    const categoryId = (await w.prisma.assetCategory.findFirstOrThrow({ where: { organisationId: w.organisationId, code: 'LAPTOP' } })).id;
    const a = await made(ops.post('/api/v1/assets').send({ name: 'ThinkPad', categoryId, condition: 'NEW', branchId: co.branch.id, value: 900_000 }));
    await staff.agent.get(`/api/v1/assets/${a}`).expect(404);
    const leaver = await member(w, co, 'Leaver');
    await ops.post(`/api/v1/assets/${a}/give`).send({ employeeId: staff.id }).expect(204);
    expect((await staff.agent.get(`/api/v1/assets/${a}`).expect(200)).body).not.toHaveProperty('value');
    await staff.agent.post(`/api/v1/assets/${a}/report`).send({ kind: 'DAMAGED', note: 'Screen cracked' }).expect(204);
    await ops.post(`/api/v1/assets/${a}/step`).send({ kind: 'DISPOSED', note: 'Old' }).expect(409);
    await ops.post(`/api/v1/assets/${a}/give`).send({ employeeId: leaver.id }).expect(204);
    const list = { use: 'LEAVING', name: 'Goodbye', departmentId: co.department.id, daysToFinish: 1, steps: [{ text: 'Collect keys' }] };
    await ops.post('/api/v1/checklists').send(list).expect(204);
    await hr.post(`/api/v1/employees/${leaver.id}/status`).send({ to: 'LEFT', reason: 'Resigned', effectiveOn: day(0) }).expect((r) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); });
    await w.settle();
    await w.settle();
    const tasks = await w.prisma.task.findMany({ where: { aboutId: leaver.id }, include: { checks: true } });
    expect(tasks.map((t) => t.title).sort()).toEqual(['Collect company property from Leaver Tester', 'Goodbye: Leaver Tester']);
    expect(tasks.flatMap((t) => t.checks.map((c) => c.text))).toContain('AST-0001, ThinkPad');
  });

  it('never lets stock go below zero, even with two people at once', async () => {
    const store = await made(ops.post('/api/v1/stock-stores').send({ name: 'Main', code: 'MAIN', branchId: co.branch.id }));
    const second = await made(ops.post('/api/v1/stock-stores').send({ name: 'Back', code: 'BACK', branchId: co.branch.id }));
    const item = await made(ops.post('/api/v1/stock-items').send({ name: 'Paper', code: 'A4', unit: 'pack', lowAt: 3 }));
    const move = (o: object) => ops.post('/api/v1/stock/movements').send({ itemId: item, storeId: store, ...o });
    await move({ kind: 'RECEIVED', quantity: 10, unitCost: 1000 }).expect(204);
    await move({ kind: 'RECEIVED', quantity: 10, unitCost: 2000 }).expect(204);
    await move({ kind: 'MOVED', quantity: 12, toStoreId: second }).expect(204);
    const both = await Promise.all([1, 2].map(() => move({ kind: 'ISSUED', quantity: 6, departmentId: co.department.id })));
    expect(both.map((r) => r.status).sort()).toEqual([204, 422]);
    await move({ kind: 'COUNTED', quantity: 1 }).expect(422);
    await move({ kind: 'COUNTED', quantity: 1, note: 'One pack was wet' }).expect(204);
    expect((await ops.get(`/api/v1/stock/${item}`).expect(200)).body).toMatchObject({ total: 13, cost: 1500, value: 19_500, low: false });
    await ops.post('/api/v1/stock/movements').send({ kind: 'ISSUED', itemId: item, storeId: second, quantity: 11, departmentId: co.department.id }).expect(204);
    expect(await w.prisma.notification.count({ where: { title: 'Paper is running low' } })).toBeGreaterThan(0);
    const sum = await w.prisma.stockMovement.aggregate({ where: { itemId: item }, _sum: { quantity: true } });
    expect(Number(sum._sum.quantity)).toBe(2);
    await ops.post(`/api/v1/stock-items/${item}/archive`).expect(409);
  });

  it('moves a task along, holds it to its steps, and says once when it is late', async () => {
    const t = await made(staff.agent.post('/api/v1/tasks').send({ kind: 'MAINTENANCE', title: 'Fix the lift', priority: 'HIGH', departmentId: away.department.id, assigneeId: outsider.user.id, dueOn: day(-2) }));
    await (await member(w, co, 'Nosy')).agent.get(`/api/v1/tasks/${t}`).expect(404);
    await w.prisma.taskCheck.create({ data: { taskId: t, order: 0, text: 'Call the engineer' } });
    await staff.agent.post(`/api/v1/tasks/${t}/status`).send({ to: 'DONE' }).expect(403);
    await outsider.agent.post(`/api/v1/tasks/${t}/status`).send({ to: 'DONE' }).expect(409);
    const s = w.app.get(TasksService);
    await s.escalate();
    await s.escalate();
    expect(await w.prisma.notification.count({ where: { userId: outsider.user.id, title: { endsWith: 'is late' } } })).toBe(1);
    const { checks } = (await outsider.agent.get(`/api/v1/tasks/${t}`)).body;
    await outsider.agent.post(`/api/v1/tasks/${t}/steps/${checks[0].id}`).send({ done: true }).expect(204);
    await outsider.agent.post(`/api/v1/tasks/${t}/status`).send({ to: 'DONE' }).expect(204);
    expect((await staff.agent.get(`/api/v1/tasks/${t}`)).body.status).toBe('DONE');
  });
});
