import { addDays, localDay, weekday } from '@kore/contracts';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import request from 'supertest';
import type { Db } from '../../src/database/prisma.service';
import { addBusinessDefaults } from '../../src/modules/organisation/business-defaults';
import { DEV_PASSWORD } from './accounts';

type Agent = ReturnType<typeof request.agent>;
const PDF = (text: string) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${text.length + 37}>>stream\nBT /F1 18 Tf 60 760 Td (${text}) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`);

export async function seedDefaults(tx: Db) {
  const { id } = await tx.organisation.findFirstOrThrow();
  await addBusinessDefaults(tx, id);
}

/** Sample work for every module. It goes through the API as the sample accounts, so it obeys the same rules as real work. */
export async function seedBusiness() {
  // The built app, because the seed runner can't read the type information that the source needs at start-up.
  const built = <T>(file: string) => import(pathToFileURL(path.resolve('dist', file)).href) as Promise<T>;
  const { createApp } = await built<typeof import('../../src/create-app')>('create-app.js');
  const { PrismaService } = await built<typeof import('../../src/database/prisma.service')>('database/prisma.service.js');
  const { JobRunner } = await built<typeof import('../../src/infrastructure/jobs/job-runner')>('infrastructure/jobs/job-runner.js');
  const { app } = await createApp();
  // Whatever this sets off is dealt with by the real server when it next runs.
  Object.assign(app.get(JobRunner), { every: () => undefined, runSoon: () => undefined });
  await app.init();
  const db = app.get(PrismaService);
  const org = await db.organisation.findFirstOrThrow();
  const today = localDay(new Date(), org.timezone);
  const day = (n: number) => addDays(today, n);
  const url = (path: string) => `/api/v1${path}`;

  const agents: Record<string, Agent> = {};
  for (const name of ['ceo', 'hr.admin', 'finance.admin', 'finance.manager', 'operations', 'manager', 'it.admin', 'recruiter', 'procurement', 'employee']) {
    const a = request.agent(app.getHttpServer()).set('X-Requested-With', 'kore-enterprise') as Agent;
    const r = await a.post(url('/auth/sign-in')).send({ email: `${name}@kore.example`, password: DEV_PASSWORD });
    if (r.status === 200 && !r.body.mfaRequired) agents[name] = a;
  }
  const as = (name: string) => {
    if (!agents[name]) throw new Error(`The sample account ${name} can’t sign in, so sample data can’t be added for it.`);
    return agents[name];
  };
  const post = async (who: string, path: string, body: object = {}): Promise<string> => {
    const r = await as(who).post(url(path)).send(body);
    if (r.status >= 300) throw new Error(`${who} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body?.id;
  };
  /** Answers each step in turn, up to `most` steps, by whoever it is waiting for. */
  const answer = async (subjectId: string, most = 9, decision = 'APPROVED', note?: string) => {
    for (let n = 0; n < most; n++) {
      let done = false;
      for (const [name, a] of Object.entries(agents)) {
        const { data } = (await a.get(url('/approvals?mine=true&pageSize=100'))).body as { data: { id: string; subjectId: string }[] };
        const found = data.find((x) => x.subjectId === subjectId);
        if (!found) continue;
        await post(name, `/approvals/${found.id}/decision`, { decision, note });
        done = true;
        break;
      }
      if (!done || decision === 'REJECTED') return;
    }
  };

  const [departments, branches, people, cats, comps, positions] = await Promise.all([db.department.findMany(), db.branch.findMany(), db.employee.findMany({ include: { position: true } }), db.expenseCategory.findMany(), db.salaryComponent.findMany(), db.position.findMany()]);
  const by = <T>(rows: T[], f: (r: T) => string) => (k: string) => {
    const x = rows.find((r) => f(r) === k);
    if (!x) throw new Error(`Sample data needs ${k}, which isn’t there.`);
    return x;
  };
  const dep = by(departments, (d) => d.code);
  const branch = by(branches, (b) => b.code);
  const person = by(people, (p) => p.firstName);
  const cat = by(cats, (c) => c.code);
  const comp = by(comps, (c) => c.code);

  // Suppliers, budgets, projects and spending over the last few months.
  const vendor: Record<string, string> = {};
  for (const v of [
    { name: 'Zenith Office Supplies', code: 'ZEN', supplies: 'Stationery and furniture', contactName: 'Mrs Okon', phone: '0800 000 1001', email: 'sales@zenith.example' },
    { name: 'Hallmark Computers', code: 'HALL', supplies: 'Laptops, printers and network equipment', contactName: 'Bayo Adewale', phone: '0800 000 1002', email: 'orders@hallmark.example' },
    { name: 'Savannah Fuels', code: 'SAV', supplies: 'Diesel and petrol', contactName: 'Musa Ali', phone: '0800 000 1003' },
    { name: 'Lekki Motors', code: 'LEK', supplies: 'Vehicle servicing and tyres', contactName: 'Tony Briggs', phone: '0800 000 1004' },
  ]) vendor[v.code] = await post('procurement', '/vendors', v);
  const project = await post('finance.admin', '/projects', { name: 'Kano field expansion', code: 'KANO-26', description: 'New collection points in the north.' });
  for (const year of new Set([Number(day(-150).slice(0, 4)), Number(today.slice(0, 4))]))
    for (const [code, amount] of [['OPS', 18_000_000], ['FIELD', 9_000_000], ['IT', 12_000_000], ['HR', 5_000_000], ['FIN', 4_000_000], ['PROC', 3_000_000]] as const) await post('finance.admin', '/budgets', { departmentId: dep(code).id, year, amount });

  const spend = (who: string, title: string, amount: number, ago: number, category: string, department: string, extra: object = {}) => post(who, '/expenses', { kind: 'PAYMENT', title, amount, spentOn: day(-ago), categoryId: cat(category).id, departmentId: dep(department).id, ...extra });
  for (let m = 4; m >= 0; m--) {
    for (const [title, amount, category, department, code] of [['Diesel for the Lagos fleet', 1_150_000 + m * 40_000, 'FUEL', 'OPS', 'SAV'], ['Office internet', 185_000, 'INTERNET', 'IT', null], ['Stationery', 64_000 + m * 9_000, 'OFFICE', 'HR', 'ZEN'], ['Field travel', 240_000 + ((m * 7) % 5) * 35_000, 'TRAVEL', 'FIELD', null], ['Truck repairs', 310_000 + ((m * 3) % 4) * 120_000, 'REPAIRS', 'OPS', 'LEK']] as const) {
      const e = await spend('operations', title, amount, m * 30 + 3, category, department, { ...(code && { vendorId: vendor[code] }), ...(department === 'FIELD' && { projectId: project }) });
      if (m === 0 && category !== 'FUEL') continue;
      await answer(e);
      const { status } = await db.expense.findUniqueOrThrow({ where: { id: e } });
      if (m > 0 && status === 'APPROVED') await post('finance.admin', `/expenses/${e}/pay`, { paidOn: day(-(m * 30)), method: 'Bank transfer', reference: `TRF-${1000 + m}` });
    }
  }
  const taxi = await post('employee', '/expenses', { kind: 'REIMBURSEMENT', title: 'Taxi to farmer meeting', amount: 14_500, spentOn: day(-2), categoryId: cat('TRAVEL').id, departmentId: dep('FIELD').id, projectId: project });
  await answer(taxi, 1);
  const lunch = await post('employee', '/expenses', { kind: 'REIMBURSEMENT', title: 'Team lunch', amount: 96_000, spentOn: day(-6), categoryId: cat('MEALS').id, departmentId: dep('FIELD').id });
  await answer(lunch, 1, 'REJECTED', 'Meals need to be agreed first.');
  await post('finance.admin', '/recurring-expenses', { name: 'Head office rent', amount: 2_400_000, every: 'QUARTER', nextOn: day(18), categoryId: cat('RENT').id, departmentId: dep('FIN').id });
  await post('finance.admin', '/recurring-expenses', { name: 'Office internet', amount: 185_000, every: 'MONTH', nextOn: day(9), categoryId: cat('INTERNET').id, departmentId: dep('IT').id });
  const box = await post('finance.admin', '/petty-cash-boxes', { name: 'Head office petty cash', branchId: branch('LAG-HQ').id, keeper: 'Adaeze Obi' });
  await post('finance.admin', `/petty-cash/${box}/entries`, { way: 'IN', amount: 100_000, text: 'Opening amount' });
  await post('finance.admin', `/petty-cash/${box}/entries`, { way: 'OUT', amount: 8_500, text: 'Drinking water' });

  // Purchasing: one finished, one on the way, one waiting for the head of IT.
  const chairs = await post('hr.admin', '/purchase-requests', { title: 'Chairs for the training room', reason: 'The old ones are broken.', departmentId: dep('HR').id, neededBy: day(14), lines: [{ name: 'Stackable chair', quantity: 20, unit: 'piece', price: 28_000 }] });
  await post('procurement', `/purchase-requests/${chairs}/quotations`, { vendorId: vendor.ZEN, amount: 548_000 });
  await answer(chairs);
  const order = await post('procurement', `/purchase-requests/${chairs}/order`, { vendorId: vendor.ZEN, expectedOn: day(5), lines: [{ name: 'Stackable chair', quantity: 20, unit: 'piece', price: 27_400 }] });
  const { lines } = (await as('procurement').get(url(`/purchase-orders/${order}`))).body;
  await post('procurement', `/purchase-orders/${order}/receive`, { receivedOn: today, note: 'The rest come next week.', lines: [{ lineId: lines[0].id, quantity: 12 }] });
  const tyres = await post('operations', '/purchase-requests', { title: 'Truck tyres', departmentId: dep('OPS').id, neededBy: day(10), lines: [{ name: 'Tyre 315/80 R22.5', quantity: 8, unit: 'piece', price: 185_000 }] });
  await answer(tyres, 1);
  await post('it.admin', '/purchase-requests', { title: 'Laptops for new starters', reason: 'Three people join next month.', departmentId: dep('IT').id, neededBy: day(21), lines: [{ name: 'Business laptop, 16 GB', quantity: 3, unit: 'piece', price: 780_000 }, { name: 'Laptop bag', quantity: 3, unit: 'piece', price: 22_000 }] });

  // Hiring.
  const at = (n: number, time: string) => new Date(`${day(n)}T${time}:00+01:00`).toISOString();
  const driver = await post('recruiter', '/vacancies', { title: 'Truck driver', branchId: branch('LAG-HQ').id, departmentId: dep('OPS').id, positionId: positions.find((p) => p.code === 'OPS-DRV')?.id, employmentType: 'FULL_TIME', openings: 2, description: 'Drive long routes between Lagos and the north.', requirements: 'Class G licence and three years of long-distance driving.', closesOn: day(25) });
  const clerk = await post('recruiter', '/vacancies', { title: 'Accounts clerk', branchId: branch('LAG-HQ').id, departmentId: dep('FIN').id, employmentType: 'FULL_TIME', openings: 1, description: 'Record payments and help close each month.', requirements: 'OND or higher in accounting.', closesOn: day(15) });
  for (const v of [driver, clerk]) {
    await post('recruiter', `/vacancies/${v}/submit`);
    await answer(v);
  }
  const stages = Object.fromEntries((await db.recruitmentStage.findMany({ where: { organisationId: org.id } })).map((s) => [s.kind, s.id]));
  const apply = async (vacancyId: string, firstName: string, lastName: string, source: string, stage?: string) => {
    const a = await post('recruiter', '/applications', { vacancyId, firstName, lastName, source, email: `${firstName}.${lastName}@mail.example`.toLowerCase(), phone: '0800 000 2000', city: 'Lagos' });
    if (stage) await post('recruiter', `/applications/${a}/move`, { stageId: stages[stage] });
    return a;
  };
  await apply(driver, 'Usman', 'Lawal', 'Referral', 'SCREENING');
  await apply(driver, 'Chinedu', 'Ibe', 'Job board');
  await apply(driver, 'Taiwo', 'Ajayi', 'Job board', 'SHORTLISTED');
  const no = await apply(driver, 'Peter', 'Akpan', 'Walk-in', 'SCREENING');
  await post('recruiter', `/applications/${no}/close`, { outcome: 'REJECTED', reason: 'No long-distance experience.' });
  const amaka = await apply(clerk, 'Amaka', 'Nnaji', 'LinkedIn', 'INTERVIEW');
  const panel = await db.user.findMany({ where: { email: { in: ['finance.manager@kore.example', 'hr.admin@kore.example'] } } });
  await post('recruiter', `/applications/${amaka}/interviews`, { title: 'First interview', at: at(3, '10:00'), minutes: 45, place: 'Meeting room 1', panel: panel.map((p) => p.id) });
  await post('recruiter', `/applications/${amaka}/notes`, { text: 'Clear on the phone. Can start in two weeks.' });
  await apply(clerk, 'Segun', 'Popoola', 'Job board', 'SCREENING');

  // Pay. Two past months paid, and this month waiting for approval.
  const base: Record<string, number> = { CEO: 1_800_000, COO: 1_400_000 };
  for (const p of people.filter((x) => x.status === 'ACTIVE' && !(x.firstName === 'Amina' && x.lastName === 'Yusuf'))) {
    const code = p.position?.code ?? '';
    const basic = base[code] ?? (/HEAD|MGR/.test(code) ? 620_000 : /WH-AST|DRV/.test(code) ? 130_000 : 260_000);
    await post('finance.admin', `/payroll/salaries/${p.id}`, { basic, effectiveFrom: p.startDate.toISOString().slice(0, 10), bankName: 'Sample Bank', bankAccount: `00000${p.staffNumber.replace(/\D/g, '').padStart(5, '0')}`, accountName: `${p.firstName} ${p.lastName}`, items: [{ componentId: comp('HOUSING').id, amount: 25 }, { componentId: comp('TRANSPORT').id, amount: 15 }, { componentId: comp('TAX').id, amount: Math.round(basic * 0.07) }] });
  }
  for (let back = 2; back >= 0; back--) {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - back);
    const run = await post('finance.admin', '/payroll/runs', { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 });
    if (back === 1) await post('finance.admin', `/payroll/runs/${run}/extras`, { employeeId: person('Femi').id, kind: 'EARNING', name: 'Long-distance bonus', amount: 25_000 });
    await post('finance.admin', `/payroll/runs/${run}/submit`);
    await answer(run, back ? 9 : 1);
    if (back) await post('finance.admin', `/payroll/runs/${run}/paid`, { paidOn: `${d.toISOString().slice(0, 8)}28` });
  }

  // Appraisals, a benefit and a note on someone's record.
  await post('hr.admin', '/reviews/cycles', { name: `${today.slice(0, 4)} yearly appraisal`, from: `${today.slice(0, 4)}-01-01`, to: today, dueOn: day(21), departmentIds: [dep('FIELD').id, dep('OPS').id] });
  const mine = (await as('employee').get(url('/reviews?mine=true'))).body.data[0];
  if (mine) await as('employee').put(url(`/reviews/${mine.id}/self`)).send({ text: 'I signed up 38 new farmers and kept every collection date.', rating: 4, goals: [{ text: 'Visit each farm group twice a month', progress: 80 }], send: true }).expect(204);
  await post('hr.admin', `/employees/${person('Blessing').id}/benefits`, { name: 'Health cover', provider: 'Sample HMO', reference: 'HMO-1042', startsOn: day(-120) });
  await post('hr.admin', `/employees/${person('Blessing').id}/conduct`, { kind: 'COMMENDATION', happenedOn: day(-15), text: 'Stayed late to help a farmer group load their harvest.' });

  // Documents, news, calendar and guides.
  const folders = Object.fromEntries((await db.folder.findMany({ where: { organisationId: org.id, employeeId: null } })).map((f) => [f.name, f.id]));
  for (const [title, folder, classification, extra] of [['Staff handbook', 'Policies', 'INTERNAL', {}], ['Health and safety policy', 'Policies', 'INTERNAL', {}], ['Expense claim form', 'Forms and templates', 'INTERNAL', {}], ['Head office lease', 'Contracts', 'CONFIDENTIAL', { expiresOn: day(40) }]] as const) {
    let r = as('hr.admin').post(url('/documents')).field('title', title).field('folderId', folders[folder]).field('classification', classification);
    for (const [k, v] of Object.entries(extra)) r = r.field(k, v);
    const { status, body } = await r.attach('file', PDF(title), `${title}.pdf`);
    if (status >= 300) throw new Error(`Document ${title}: ${JSON.stringify(body)}`);
    await answer(body.id);
  }
  await post('hr.admin', '/news', { kind: 'NEWS', title: 'Welcome to Korè Enterprise', body: 'Leave, attendance, expenses and documents are now in one place. Ask HR if something doesn’t look right.', mustConfirm: false });
  await post('hr.admin', '/news', { kind: 'POLICY', title: 'New rules for company vehicles', body: 'Check tyres, oil and lights before every trip. Record each fuel stop the same day.\n\nPlease confirm that you’ve read this.', mustConfirm: true });
  let monday = day(1);
  while (weekday(monday) !== 1) monday = addDays(monday, 1);
  const gap = Math.round((Date.parse(monday) - Date.parse(today)) / 86_400_000);
  await post('hr.admin', '/calendar', { kind: 'EVENT', title: 'All staff meeting', place: 'Head office, ground floor', startsAt: at(gap, '09:00'), endsAt: at(gap, '10:00') });
  await post('hr.admin', '/guides', { title: 'How to claim an expense', topic: 'Money', body: 'Open Spending, choose Add expense, and attach a photo of the receipt.\n\nYour manager answers first, then finance. You’ll get a notification each time.' });
  await post('hr.admin', '/guides', { title: 'What to do when you’re sick', topic: 'Leave', body: 'Tell your manager before your shift starts. Then ask for sick leave here, and attach a doctor’s note if you’re away for more than two days.' });

  // Things the company owns.
  const kinds = Object.fromEntries((await db.assetCategory.findMany({ where: { organisationId: org.id } })).map((c) => [c.code, c.id]));
  const asset = (name: string, code: string, at_: string, value: number, serial?: string) => post('operations', '/assets', { name, categoryId: kinds[code], serial, condition: 'GOOD', branchId: branch(at_).id, value, boughtOn: day(-300), vendorId: code === 'LAPTOP' ? vendor.HALL : null });
  for (const [who, serial] of [['Blessing', 'HP-20411'], ['Ngozi', 'HP-20412'], ['Chidi', 'HP-20413'], ['Uche', 'HP-20414']]) await post('operations', `/assets/${await asset('HP ProBook 450', 'LAPTOP', 'LAG-HQ', 690_000, serial)}/give`, { employeeId: person(who).id });
  await asset('HP ProBook 450', 'LAPTOP', 'LAG-HQ', 690_000, 'HP-20415');
  const printer = await asset('LaserJet M404', 'PRINTER', 'LAG-HQ', 320_000, 'LJ-7731');
  await post('operations', `/assets/${printer}/give`, { departmentId: dep('HR').id });
  await post('operations', `/assets/${printer}/report`, { kind: 'DAMAGED', note: 'Paper jams on every page.' });
  await post('operations', `/assets/${printer}/step`, { kind: 'REPAIR_STARTED', note: 'Sent to the supplier.' });
  const truck = await post('operations', '/vehicles', { name: 'Volvo FH 460', plate: 'LAG-214-XK', kind: 'Truck', driverId: person('Femi').id, odometer: 184_200, licenceUntil: day(22), insuranceUntil: day(190), roadworthyUntil: day(75) });
  await post('operations', '/vehicles', { name: 'Toyota Hilux', plate: 'KAN-087-BR', kind: 'Pickup', driverId: person('Yakubu').id, odometer: 61_900, licenceUntil: day(140), insuranceUntil: day(140), roadworthyUntil: day(-4) });
  await post('operations', `/vehicles/${truck}/logs`, { kind: 'FUEL', on: day(-3), text: '320 litres at Ore', odometer: 185_050, cost: 384_000 });
  await post('operations', `/vehicles/${truck}/logs`, { kind: 'SERVICE', on: day(-20), text: 'Oil, filters and brakes', cost: 145_000 });

  const store = await post('operations', '/stock-stores', { name: 'Ibadan warehouse store', code: 'IBD', branchId: branch('IBD-WH').id });
  const desk = await post('operations', '/stock-stores', { name: 'Head office cupboard', code: 'HQ', branchId: branch('LAG-HQ').id });
  for (const [name, code, category, unit, lowAt, got, price, used] of [['A4 paper', 'A4', 'Stationery', 'pack', 10, 60, 5_200, 22], ['Packing tape', 'TAPE', 'Packaging', 'roll', 20, 120, 900, 106], ['Grain sacks 50 kg', 'SACK', 'Packaging', 'piece', 500, 4_000, 350, 1_250], ['Safety gloves', 'GLOVE', 'Safety', 'pair', 15, 40, 1_800, 12]] as const) {
    const itemId = await post('operations', '/stock-items', { name, code, category, unit, lowAt });
    const storeId = category === 'Stationery' ? desk : store;
    await post('operations', '/stock/movements', { kind: 'RECEIVED', itemId, storeId, quantity: got, unitCost: price });
    await post('operations', '/stock/movements', { kind: 'ISSUED', itemId, storeId, quantity: used, departmentId: dep(category === 'Stationery' ? 'HR' : 'OPS').id });
  }

  // Everyday work.
  const users = by(await db.user.findMany(), (u) => u.email.split('@')[0]);
  const work = (who: string, kind: string, title: string, priority: string, code: string, assignee: string | null, due: number, detail?: string) => post(who, '/tasks', { kind, title, detail, priority, departmentId: dep(code).id, assigneeId: assignee ? users(assignee).id : null, dueOn: day(due) });
  await work('operations', 'TASK', 'Plan next week’s Kano route', 'HIGH', 'OPS', 'operations', 2);
  const late = await work('manager', 'MAINTENANCE', 'Fix the gate at the Kano depot', 'URGENT', 'FIELD', 'manager', -3, 'It doesn’t lock at night.');
  await post('manager', `/tasks/${late}/status`, { to: 'DOING' });
  await post('manager', `/tasks/${late}/comments`, { text: 'The welder comes on Thursday.' });
  await work('employee', 'REQUEST', 'New SIM card for the field tablet', 'NORMAL', 'IT', null, 5);
  await work('operations', 'INCIDENT', 'Truck scraped at the Ore checkpoint', 'HIGH', 'OPS', 'operations', 1, 'Nobody was hurt. The left mirror is broken.');
  await post('operations', `/tasks/${await work('operations', 'TASK', 'Count sacks in Ibadan', 'NORMAL', 'OPS', 'operations', -1)}/status`, { to: 'DONE' });
  await post('operations', '/checklists', { name: 'Get a new starter ready', use: 'JOINING', departmentId: dep('HR').id, daysToFinish: 5, steps: ['Prepare a desk', 'Make the ID card', 'Give a staff card', 'Show the building and the fire exits', 'Introduce the team'].map((text) => ({ text })) });
  await post('operations', '/checklists', { name: 'When someone leaves', use: 'LEAVING', departmentId: dep('HR').id, daysToFinish: 3, steps: ['Collect the staff card and ID card', 'Close email and other accounts', 'Pay what is owed', 'Exit talk'].map((text) => ({ text })) });
  await post('operations', '/checklists', { name: 'Monthly fire safety check', use: 'REPEATING', departmentId: dep('OPS').id, every: 'MONTH', nextOn: day(6), daysToFinish: 3, steps: ['Test the alarm', 'Check every extinguisher', 'Clear the exits'].map((text) => ({ text })) });
  await app.close();
}
