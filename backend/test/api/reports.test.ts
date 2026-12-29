import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addBusinessDefaults } from '../../src/modules/organisation/business-defaults';
import { REPORTS, months, top } from '../../src/modules/reports/report-list';
import { approve, company, member } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let co: Awaited<ReturnType<typeof company>>, other: typeof co;
let staff: Awaited<ReturnType<typeof member>>, manager: typeof staff, admin: Agent;
const range = 'from=2026-01-01&to=2026-12-31';
beforeAll(async () => {
  w = await World.create();
  [co, other] = [await company(w), await company(w)];
  await addBusinessDefaults(w.prisma as never, w.organisationId);
  manager = await member(w, co, 'Musa', 'department_manager');
  staff = await member(w, co, 'Ada', 'employee', { managerId: manager.id });
  admin = await w.as('super_admin');
  const categoryId = (await w.prisma.expenseCategory.findFirstOrThrow({ where: { organisationId: w.organisationId, code: 'FUEL' } })).id;
  for (const [departmentId, amount] of [[co.department.id, 1000], [other.department.id, 5000]] as const) {
    const { body } = await admin.post('/api/v1/expenses').send({ kind: 'PAYMENT', title: '=Fuel', amount, spentOn: '2026-03-02', categoryId, departmentId }).expect(201);
    const finance = await w.as('finance_manager');
    if (departmentId === co.department.id) await approve(finance, body.id).catch(() => undefined);
  }
});
afterAll(() => w.close());

describe('reports', () => {
  it('runs every report, on screen and as downloads', async () => {
    const list = (await admin.get('/api/v1/reports').expect(200)).body as { key: string }[];
    expect(list.map((r) => r.key)).toEqual(REPORTS.map((r) => r.key));
    for (const { key } of list) {
      const span = key === 'attendance' ? 'from=2026-03-01&to=2026-03-31' : range;
      const r = (await admin.get(`/api/v1/reports/${key}?${span}`).expect(200)).body;
      for (const row of r.rows) expect(row, key).toHaveLength(r.columns.length);
      expect((await admin.get(`/api/v1/reports/${key}/csv?${span}`).expect(200)).headers['content-disposition']).toContain('.csv');
      expect((await admin.get(`/api/v1/reports/${key}/pdf?${span}`).expect(200)).headers['content-type']).toContain('pdf');
    }
  });

  it('shows each person only what their own access covers', async () => {
    const seen = (await manager.agent.get('/api/v1/reports').expect(200)).body.map((r: { key: string }) => r.key);
    expect(seen).toContain('spending');
    expect(seen).not.toContain('payroll');
    await manager.agent.get(`/api/v1/reports/payroll?${range}`).expect(404);
    const mine = (await manager.agent.get(`/api/v1/reports/spending?${range}`).expect(200)).body;
    expect(mine.rows).toHaveLength(1);
    await staff.agent.get('/api/v1/reports').expect(403);
    await admin.get('/api/v1/reports/spending?from=2026-02-01&to=2026-01-01').expect(422);
    await admin.get(`/api/v1/reports/spending?${range}&status=NOPE`).expect(422);
    // Text that a spreadsheet would run as a formula is made safe.
    expect((await admin.get(`/api/v1/reports/spending/csv?${range}`)).text).not.toMatch(/(^|,)"?=Fuel/m);
  });

  it('gives each person the home page their role allows', async () => {
    const all = (await admin.get(`/api/v1/home?${range}`).expect(200)).body;
    expect(all).toMatchObject({ people: { total: expect.any(Number) }, spending: { waiting: expect.any(Number) } });
    expect(all.spending.months).toHaveLength(12);
    expect((await staff.agent.get(`/api/v1/home?${range}`).expect(200)).body).toMatchObject({ people: null, attendance: null, spending: null, budgets: null, payroll: null, assets: null, tasks: { open: 0, late: 0 } });
  });

  it('folds small names into Other and keeps empty months', () => {
    expect(top([5, 4, 3, 2, 1], String, (x) => x, 3)).toEqual([{ name: '5', values: [5] }, { name: '4', values: [4] }, { name: 'Other', values: [6] }]);
    expect(months({ from: '2026-11-15', to: '2027-02-01' }, [{ d: '2027-01-03' }], (r) => r.d, [() => 2]).map((m) => [m.name, m.values[0]])).toEqual([['Nov 2026', 0], ['Dec 2026', 0], ['Jan 2027', 2], ['Feb 2027', 0]]);
  });
});
