import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addBusinessDefaults } from '../../src/modules/organisation/business-defaults';
import { approve, company, member } from '../support/company';
import { type Agent, World } from '../support/world';

let w: World;
let co: Awaited<ReturnType<typeof company>>;
let hr: Agent, recruiter: Agent, ceo: Agent, accounts: Awaited<ReturnType<typeof member>>, finance: Agent;
beforeAll(async () => {
  w = await World.create();
  co = await company(w);
  await addBusinessDefaults(w.prisma as never, w.organisationId);
  [hr, recruiter, ceo, finance] = await Promise.all(['hr_admin', 'recruitment_officer', 'ceo', 'finance_manager'].map((r) => w.as(r as 'ceo')));
  accounts = await member(w, co, 'Funmi', 'finance_admin');
});
afterAll(() => w.close());
const made = async (r: { expect: (n: number) => Promise<{ body: { id: string } }> }) => (await r.expect(201)).body.id;
const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

describe('hiring', () => {
  it('takes someone from a vacancy to an employee without sending any email', async () => {
    const vacancy = { title: 'Dispatcher', branchId: co.branch.id, departmentId: co.department.id, employmentType: 'FULL_TIME', openings: 1, description: 'Plan routes.' };
    await recruiter.post('/api/v1/vacancies').send({ ...vacancy, salaryFrom: 1 }).expect(403);
    const v = await made(recruiter.post('/api/v1/vacancies').send(vacancy));
    const person = { firstName: 'Ife', lastName: 'Ade', email: 'ife@mail.example', phone: '0803', expectedSalary: 250_000, vacancyId: v };
    await recruiter.post('/api/v1/applications').send(person).expect(409);
    await recruiter.post(`/api/v1/vacancies/${v}/submit`).expect(204);
    await approve(hr, v);
    const a = await made(recruiter.post('/api/v1/applications').send(person));
    await recruiter.post('/api/v1/applications').send(person).expect(409);

    const seen = (await recruiter.get(`/api/v1/applications/${a}`).expect(200)).body;
    expect(seen).not.toHaveProperty('expectedSalary');
    const step = (kind: string) => seen.stages.find((s: { kind: string }) => s.kind === kind).id;
    await recruiter.post(`/api/v1/applications/${a}/move`).send({ stageId: step('HIRED') }).expect(409);
    await recruiter.post(`/api/v1/applications/${a}/move`).send({ stageId: step('INTERVIEW') }).expect(204);

    // An interviewer sees only this person, and other opinions only after giving their own.
    const [one, two] = [await member(w, co, 'Panel'), await member(w, co, 'Second')];
    await one.agent.get(`/api/v1/applications/${a}`).expect(404);
    await recruiter.post(`/api/v1/applications/${a}/interviews`).send({ title: 'First interview', at: soon(2), minutes: 45, place: 'Room 2', panel: [one.user.id, two.user.id] }).expect(204);
    const [mine] = (await one.agent.get('/api/v1/recruitment/my-interviews').expect(200)).body;
    await one.agent.post(`/api/v1/interviews/${mine.id}/feedback`).send({ score: 4, hire: true, strengths: 'Calm' }).expect(204);
    await one.agent.post(`/api/v1/interviews/${mine.id}/feedback`).send({ score: 1, hire: false }).expect(409);
    const panel = (await two.agent.get(`/api/v1/applications/${a}`).expect(200)).body.interviews[0].panel;
    expect(panel.find((p: { id: string }) => p.id === one.user.id)).not.toHaveProperty('score');

    const offer = { salary: 260_000, startDate: soon(20).slice(0, 10), replyBy: soon(7).slice(0, 10) };
    await recruiter.post(`/api/v1/applications/${a}/offers`).send(offer).expect(403);
    const o = await made(hr.post(`/api/v1/applications/${a}/offers`).send(offer));
    await hr.get(`/api/v1/offers/${o}/letter`).expect(409);
    await approve(ceo, o);
    expect((await hr.get(`/api/v1/offers/${o}/letter`).expect(200)).body.text).toContain('₦260,000.00');
    await hr.post(`/api/v1/applications/${a}/hire`).send({ startDate: offer.startDate }).expect(409);
    for (const to of ['SENT', 'ACCEPTED']) await hr.post(`/api/v1/offers/${o}/status`).send({ to }).expect(204);
    const both = await Promise.all([1, 2].map(() => hr.post(`/api/v1/applications/${a}/hire`).send({ startDate: offer.startDate })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const e = await w.prisma.employee.findMany({ where: { organisationId: w.organisationId, firstName: 'Ife' } });
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ personalEmail: 'ife@mail.example', status: 'ONBOARDING', departmentId: co.department.id });
    expect((await hr.get(`/api/v1/vacancies/${v}`)).body).toMatchObject({ status: 'CLOSED', hired: 1 });
    await w.settle();
    expect(await w.prisma.folder.count({ where: { employeeId: e[0].id } })).toBe(1);
    expect(w.mails).toHaveLength(0);
  });
});

describe('payroll', () => {
  it('works out, approves and records a month, and shows people only their own pay', async () => {
    const joiner = await member(w, co, 'Kemi', 'employee', { startDate: new Date('2026-03-01') });
    const url = `/api/v1/payroll/salaries/${joiner.id}`;
    const housing = await w.prisma.salaryComponent.findFirstOrThrow({ where: { organisationId: w.organisationId, code: 'HOUSING' } });
    const salary = { basic: 200_000, effectiveFrom: '2026-01-01', bankName: 'GTBank', bankAccount: '0001112223', items: [{ componentId: housing.id, amount: 25 }] };
    // HR is kept apart from pay, and nobody sets their own.
    await hr.get(url).expect(403);
    await hr.post(url).send(salary).expect(403);
    await accounts.agent.post(`/api/v1/payroll/salaries/${accounts.id}`).send(salary).expect(403);
    await accounts.agent.post(url).send(salary).expect(204);
    const type = await w.prisma.leaveType.create({ data: { organisationId: w.organisationId, name: 'Unpaid', code: 'UNP', paid: false } });
    await w.prisma.leaveRequest.create({ data: { employeeId: joiner.id, typeId: type.id, from: new Date('2026-04-06'), to: new Date('2026-04-07'), status: 'APPROVED', requestedBy: 'x', days: { create: [{ day: new Date('2026-04-06'), amount: 1 }, { day: new Date('2026-04-07'), amount: 1 }] } } });

    const run = await made(accounts.agent.post('/api/v1/payroll/runs').send({ year: 2026, month: 4 }));
    await accounts.agent.post('/api/v1/payroll/runs').send({ year: 2026, month: 4 }).expect(409);
    await accounts.agent.post(`/api/v1/payroll/runs/${run}/extras`).send({ employeeId: joiner.id, kind: 'EARNING', name: 'Bonus', amount: 10_000 }).expect(204);
    const [slip] = (await accounts.agent.get(`/api/v1/payroll/runs/${run}/payslips?search=Kemi`).expect(200)).body.data;
    // 200,000 + 25% = 250,000. Two of 22 working days unpaid = 22,727.27. Pension 8% of basic = 16,000. Bonus 10,000.
    expect(slip).toMatchObject({ gross: 260_000, deductions: 38_727.27, net: 221_272.73 });
    expect((await joiner.agent.get('/api/v1/payslips/mine').expect(200)).body).toEqual([]);
    await joiner.agent.get(`/api/v1/payslips/${slip.id}/pdf`).expect(404);

    await accounts.agent.post(`/api/v1/payroll/runs/${run}/submit`).expect(204);
    await accounts.agent.post(`/api/v1/payroll/runs/${run}/calculate`).expect(409);
    await accounts.agent.get(`/api/v1/payroll/runs/${run}/bank`).expect(409);
    await expect(approve(accounts.agent, run)).rejects.toThrow();
    await approve(finance, run);
    await approve(ceo, run);
    const bank = await accounts.agent.get(`/api/v1/payroll/runs/${run}/bank`).expect(200);
    expect(bank.text).toContain('0001112223');
    await accounts.agent.post(`/api/v1/payroll/runs/${run}/paid`).send({ paidOn: '2026-04-28' }).expect(204);
    await accounts.agent.post(`/api/v1/payroll/runs/${run}/paid`).send({ paidOn: '2026-04-28' }).expect(409);
    const [final] = (await joiner.agent.get('/api/v1/payslips/mine')).body;
    expect(final.net).toBe(221_272.73);
    const pdf = await joiner.agent.get(`/api/v1/payslips/${final.id}/pdf`).buffer(true).parse((res, done) => { const b: Buffer[] = []; res.on('data', (d: Buffer) => b.push(d)); res.on('end', () => done(null, Buffer.concat(b))); }).expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await (await member(w, co, 'Nosy')).agent.get(`/api/v1/payslips/${final.id}/pdf`).expect(404);
    const log = JSON.stringify(await w.prisma.auditLog.findMany({ where: { organisationId: w.organisationId, action: { startsWith: 'salary' } } }));
    expect(log).not.toMatch(/200000|0001112223/);
  });
});

describe('appraisals and conduct', () => {
  it('keeps drafts private until each side sends them', async () => {
    const boss = await member(w, co, 'Boss');
    const kid = await member(w, co, 'Kid', 'employee', { managerId: boss.id });
    await hr.post('/api/v1/reviews/cycles').send({ name: 'Mid-year', from: '2026-01-01', to: '2026-06-30', dueOn: '2026-07-15' }).expect(201);
    const [r] = (await kid.agent.get('/api/v1/reviews?mine=true').expect(200)).body.data;
    const self = { text: 'Good half', rating: 4, goals: [{ text: 'Faster dispatch', progress: 80 }] };
    await kid.agent.put(`/api/v1/reviews/${r.id}/self`).send({ ...self, send: false }).expect(204);
    expect((await boss.agent.get(`/api/v1/reviews/${r.id}`).expect(200)).body.selfText).toBeNull();
    await boss.agent.put(`/api/v1/reviews/${r.id}/answer`).send({ text: 'x', rating: 1, send: true }).expect(403);
    await kid.agent.put(`/api/v1/reviews/${r.id}/self`).send({ ...self, send: true }).expect(204);
    await boss.agent.put(`/api/v1/reviews/${r.id}/answer`).send({ text: 'Agreed', rating: 5, send: false }).expect(204);
    for (const who of [kid.agent, hr]) expect((await who.get(`/api/v1/reviews/${r.id}`)).body).toMatchObject({ text: null, rating: null });
    await boss.agent.put(`/api/v1/reviews/${r.id}/answer`).send({ text: 'Agreed', rating: 5, send: true }).expect(204);
    expect((await kid.agent.get(`/api/v1/reviews/${r.id}`)).body).toMatchObject({ text: 'Agreed', rating: 5, turn: 'CONFIRM' });
    await kid.agent.post(`/api/v1/reviews/${r.id}/confirm`).send({ reply: 'Thanks' }).expect(204);

    const add = (kind: string, text: string) => hr.post(`/api/v1/employees/${kid.id}/conduct`).send({ kind, happenedOn: '2026-02-01', text });
    await add('NOTE', 'For HR only').expect(201);
    await add('COMMENDATION', 'Helped a customer').expect(201);
    const own = (await kid.agent.get(`/api/v1/employees/${kid.id}/conduct`).expect(200)).body.conduct;
    expect(own.map((c: { kind: string }) => c.kind)).toEqual(['COMMENDATION']);
    await boss.agent.get(`/api/v1/employees/${kid.id}/conduct`).expect(404);
  });
});
