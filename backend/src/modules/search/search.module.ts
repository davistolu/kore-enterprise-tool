import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { AnyUser } from '../../common/decorators/access.decorators';
import { contains } from '../../common/pagination';
import { Text } from '../../common/validation/fields';
import { PrismaService } from '../../database/prisma.service';
import { employeesWithin } from '../employees/employee-scope';
import { within } from '../../common/scope';
import type { Prisma } from '../../generated/prisma/client';
import { AssetsService } from '../assets/assets.module';
import { DocumentsService } from '../documents/documents.module';
import { TasksService } from '../operations/operations.module';
import type { PermissionKey } from '../roles/permission-catalogue';

export class SearchQueryDto {
  @Text({ min: 2, max: 80 }) q: string;
}

interface Hit {
  type: string;
  id: string;
  title: string;
  detail: string | null;
  link: string;
}

interface Source {
  permission: PermissionKey;
  find: (prisma: PrismaService, actor: Actor, q: string) => Promise<Hit[]>;
}

const TAKE = 5;

/** Each source runs only when the person holds its permission, and finds only what that person's own lists would show. */
const SOURCES: Source[] = [
  {
    permission: 'employees.view',
    find: async (p, a, q) =>
      (await p.employee.findMany({ where: { AND: [employeesWithin(a, 'employees.view'), ...q.split(/\s+/).map((w) => ({ OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { staffNumber: contains(w) }] }))] }, include: { department: true }, take: TAKE })).map((e) => ({ type: 'Employees', id: e.id, title: `${e.firstName} ${e.lastName}`, detail: `${e.staffNumber}, ${e.department.name}`, link: `/people/${e.id}` })),
  },
  {
    permission: 'users.view',
    find: async (p, a, q) =>
      (await p.user.findMany({ where: { organisationId: a.organisationId, AND: q.split(/\s+/).map((w) => ({ OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { email: contains(w) }] })) }, take: TAKE })).map((u) => ({ type: 'User accounts', id: u.id, title: `${u.firstName} ${u.lastName}`, detail: u.email, link: `/settings/users/${u.id}` })),
  },
  {
    permission: 'organisation.view',
    find: async (p, a, q) =>
      (await p.department.findMany({ where: { organisationId: a.organisationId, status: 'ACTIVE', OR: [{ name: contains(q) }, { code: contains(q) }] }, take: TAKE })).map((d) => ({ type: 'Departments', id: d.id, title: d.name, detail: d.code, link: `/organisation/departments?search=${encodeURIComponent(d.name)}` })),
  },
  {
    permission: 'organisation.view',
    find: async (p, a, q) =>
      (await p.position.findMany({ where: { organisationId: a.organisationId, status: 'ACTIVE', OR: [{ title: contains(q) }, { code: contains(q) }] }, include: { department: true }, take: TAKE })).map((d) => ({ type: 'Positions', id: d.id, title: d.title, detail: d.department.name, link: `/organisation/positions?search=${encodeURIComponent(d.title)}` })),
  },
  {
    permission: 'organisation.view',
    find: async (p, a, q) =>
      (await p.branch.findMany({ where: { organisationId: a.organisationId, status: 'ACTIVE', OR: [{ name: contains(q) }, { code: contains(q) }, { city: contains(q) }] }, take: TAKE })).map((d) => ({ type: 'Branches', id: d.id, title: d.name, detail: d.city, link: `/organisation/branches?search=${encodeURIComponent(d.name)}` })),
  },
  {
    permission: 'tasks.view',
    find: async (p, a, q) => (await p.task.findMany({ where: { AND: [TasksService.seen(a), { OR: [{ title: contains(q) }, { number: contains(q) }] }] }, include: { department: true }, orderBy: { createdAt: 'desc' }, take: TAKE })).map((t) => ({ type: 'Tasks', id: t.id, title: t.title, detail: `${t.number}, ${t.department.name}`, link: `/tasks/${t.id}` })),
  },
  {
    permission: 'documents.view',
    find: async (p, a, q) => (await p.document.findMany({ where: { AND: [DocumentsService.seen(a), { status: { not: 'ARCHIVED' } }, { OR: [{ title: contains(q) }, { category: contains(q) }] }] }, include: { folder: true }, orderBy: { updatedAt: 'desc' }, take: TAKE })).map((d) => ({ type: 'Documents', id: d.id, title: d.title, detail: d.folder.name, link: `/documents/${d.id}` })),
  },
  {
    permission: 'expenses.view',
    find: async (p, a, q) => (await p.expense.findMany({ where: { AND: [within(a, 'expenses.view', { own: 'requestedById', department: 'departmentId' }) as Prisma.ExpenseWhereInput, { OR: [{ title: contains(q) }, { number: contains(q) }] }] }, include: { department: true }, orderBy: { createdAt: 'desc' }, take: TAKE })).map((x) => ({ type: 'Expenses', id: x.id, title: x.title, detail: `${x.number}, ${x.department.name}`, link: `/spending/${x.id}` })),
  },
  {
    permission: 'purchases.view',
    find: async (p, a, q) => (await p.purchaseRequest.findMany({ where: { AND: [within(a, 'purchases.view', { own: 'requestedById', department: 'departmentId' }) as Prisma.PurchaseRequestWhereInput, { OR: [{ title: contains(q) }, { number: contains(q) }] }] }, orderBy: { createdAt: 'desc' }, take: TAKE })).map((x) => ({ type: 'Purchase requests', id: x.id, title: x.title, detail: x.number, link: `/purchasing/requests/${x.id}` })),
  },
  {
    permission: 'purchases.view',
    find: async (p, a, q) => (await p.purchaseOrder.findMany({ where: { organisationId: a.organisationId, request: within(a, 'purchases.view', { own: 'requestedById', department: 'departmentId' }) as Prisma.PurchaseRequestWhereInput, OR: [{ number: contains(q) }, { vendor: { name: contains(q) } }] }, include: { vendor: true }, orderBy: { createdAt: 'desc' }, take: TAKE })).map((x) => ({ type: 'Purchase orders', id: x.id, title: x.number, detail: x.vendor.name, link: `/purchasing/orders/${x.id}` })),
  },
  {
    permission: 'vendors.view',
    find: async (p, a, q) => (await p.vendor.findMany({ where: { organisationId: a.organisationId, status: 'ACTIVE', OR: [{ name: contains(q) }, { code: contains(q) }, { supplies: contains(q) }] }, take: TAKE })).map((v) => ({ type: 'Suppliers', id: v.id, title: v.name, detail: v.supplies, link: `/purchasing/suppliers?search=${encodeURIComponent(v.name)}` })),
  },
  {
    permission: 'recruitment.view',
    find: async (p, a, q) => (await p.vacancy.findMany({ where: { AND: [within(a, 'recruitment.view', { own: 'createdById', department: 'departmentId', branch: 'branchId' }) as Prisma.VacancyWhereInput, { OR: [{ title: contains(q) }, { number: contains(q) }] }] }, orderBy: { createdAt: 'desc' }, take: TAKE })).map((v) => ({ type: 'Vacancies', id: v.id, title: v.title, detail: v.number, link: `/recruitment/vacancies/${v.id}` })),
  },
  {
    permission: 'recruitment.view',
    find: async (p, a, q) => (await p.jobApplication.findMany({ where: { vacancy: within(a, 'recruitment.view', { own: 'createdById', department: 'departmentId', branch: 'branchId' }) as Prisma.VacancyWhereInput, applicant: { AND: q.split(/\s+/).map((w) => ({ OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { email: contains(w) }] })) } }, include: { applicant: true, vacancy: true }, orderBy: { createdAt: 'desc' }, take: TAKE })).map((x) => ({ type: 'Applicants', id: x.id, title: `${x.applicant.firstName} ${x.applicant.lastName}`, detail: x.vacancy.title, link: `/recruitment/applicants/${x.id}` })),
  },
  {
    permission: 'assets.view',
    find: async (p, a, q) => (await p.asset.findMany({ where: { AND: [AssetsService.seen(a), { OR: [{ name: contains(q) }, { tag: contains(q) }, { serial: contains(q) }] }] }, take: TAKE })).map((x) => ({ type: 'Assets', id: x.id, title: x.name, detail: x.tag, link: `/assets/${x.id}` })),
  },
  {
    permission: 'vehicles.view',
    find: async (p, a, q) => (await p.vehicle.findMany({ where: { organisationId: a.organisationId, status: 'ACTIVE', OR: [{ name: contains(q) }, { plate: contains(q) }] }, take: TAKE })).map((v) => ({ type: 'Vehicles', id: v.id, title: v.name, detail: v.plate, link: `/vehicles/${v.id}` })),
  },
  {
    permission: 'stock.view',
    find: async (p, a, q) => (await p.stockItem.findMany({ where: { organisationId: a.organisationId, status: 'ACTIVE', OR: [{ name: contains(q) }, { code: contains(q) }] }, take: TAKE })).map((i) => ({ type: 'Stock', id: i.id, title: i.name, detail: i.code, link: `/stock/${i.id}` })),
  },
];

@ApiTags('Search')
@Controller('search')
export class SearchController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @AnyUser()
  async search(@Query() { q }: SearchQueryDto): Promise<Hit[]> {
    const actor = RequestContext.actor();
    const found = await Promise.all(SOURCES.filter((s) => actor.permissions.has(s.permission)).map((s) => s.find(this.prisma, actor, q)));
    return found.flat();
  }
}

@Module({ controllers: [SearchController] })
export class SearchModule {}
