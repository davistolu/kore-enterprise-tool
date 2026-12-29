import type { Db } from '../../database/prisma.service';
import type { ApprovalKind, StageKind } from '../../generated/prisma/client';

const STAGES: [string, StageKind][] = [['Applied', 'APPLIED'], ['Screening', 'SCREENING'], ['Shortlisted', 'SHORTLISTED'], ['Interview', 'INTERVIEW'], ['Assessment', 'ASSESSMENT'], ['Offer', 'OFFER'], ['Hired', 'HIRED']];
const EXPENSES = [['Travel and transport', 'TRAVEL'], ['Fuel', 'FUEL'], ['Office supplies', 'OFFICE'], ['Utilities', 'UTILITIES'], ['Rent', 'RENT'], ['Internet and phone', 'INTERNET'], ['Repairs and maintenance', 'REPAIRS'], ['Training', 'TRAINING'], ['Meals and entertainment', 'MEALS'], ['Equipment', 'EQUIPMENT'], ['Professional fees', 'FEES'], ['Other', 'OTHER']];
const ASSETS = [['Laptops', 'LAPTOP'], ['Desktop computers', 'DESKTOP'], ['Monitors', 'MONITOR'], ['Phones', 'PHONE'], ['Furniture', 'FURNITURE'], ['Printers', 'PRINTER'], ['Network equipment', 'NETWORK'], ['Vehicles', 'VEHICLE'], ['Office equipment', 'OFFICE']];
type Step = 'MANAGER' | 'DEPARTMENT_HEAD' | { role: string };
const RULES: { kind: ApprovalKind; name: string; minAmount?: number; steps: Step[] }[] = [
  { kind: 'EXPENSE', name: 'Everyday spending', steps: ['MANAGER', { role: 'finance_manager' }] },
  { kind: 'EXPENSE', name: 'Large spending', minAmount: 500_000, steps: ['MANAGER', { role: 'finance_manager' }, { role: 'ceo' }] },
  { kind: 'PURCHASE', name: 'Everyday purchases', steps: ['DEPARTMENT_HEAD', { role: 'finance_manager' }] },
  { kind: 'PURCHASE', name: 'Large purchases', minAmount: 1_000_000, steps: ['DEPARTMENT_HEAD', { role: 'finance_manager' }, { role: 'ceo' }] },
  { kind: 'VACANCY', name: 'New vacancies', steps: ['DEPARTMENT_HEAD', { role: 'hr_admin' }] },
  { kind: 'OFFER', name: 'Job offers', steps: [{ role: 'ceo' }] },
  { kind: 'PAYROLL', name: 'Monthly payroll', steps: [{ role: 'finance_manager' }, { role: 'ceo' }] },
  { kind: 'DOCUMENT', name: 'Company documents', steps: [{ role: 'hr_admin' }] },
];

/** A starting point for a new company. Everything here can be changed on screen. Runs once for each organisation. */
export async function addBusinessDefaults(tx: Db, organisationId: string) {
  await tx.recruitmentStage.createMany({ data: STAGES.map(([name, kind], order) => ({ organisationId, name, kind, order })) });
  await tx.expenseCategory.createMany({ data: EXPENSES.map(([name, code]) => ({ organisationId, name, code })), skipDuplicates: true });
  await tx.assetCategory.createMany({ data: ASSETS.map(([name, code]) => ({ organisationId, name, code })), skipDuplicates: true });
  // Rates are the usual starting ones. An accountant has to check them, and income tax, before the first payroll.
  await tx.salaryComponent.createMany({
    data: [
      { organisationId, name: 'Housing allowance', code: 'HOUSING', kind: 'EARNING', calculation: 'PERCENT_OF_BASIC', usual: 25 }, { organisationId, name: 'Transport allowance', code: 'TRANSPORT', kind: 'EARNING', calculation: 'PERCENT_OF_BASIC', usual: 15 },
      { organisationId, name: 'Pension', code: 'PENSION', kind: 'DEDUCTION', calculation: 'PERCENT_OF_BASIC', usual: 8, forEveryone: true }, { organisationId, name: 'Income tax', code: 'TAX', kind: 'DEDUCTION', calculation: 'FIXED', usual: 0 },
    ],
    skipDuplicates: true,
  });
  await tx.folder.createMany({ data: ['Policies', 'Forms and templates', 'Contracts'].map((name) => ({ organisationId, name })) });
  const roles = new Map((await tx.role.findMany({ where: { organisationId } })).map((r) => [r.key, r.id]));
  for (const r of RULES) {
    const steps = r.steps.map((s, i) => (typeof s === 'string' ? { order: i + 1, approver: s } : { order: i + 1, approver: 'ROLE' as const, roleId: roles.get(s.role)! }));
    await tx.approvalRule.create({ data: { organisationId, kind: r.kind, name: r.name, minAmount: r.minAmount, steps: { create: steps } } });
  }
}
