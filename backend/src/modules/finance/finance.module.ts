import { Body, Controller, Delete, Get, Header, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { ListQueryDto } from '../../common/pagination';
import { recordsController } from '../../common/records';
import { isoDay, naira, num, toDay } from '../../common/values';
import { RequestContext } from '../../common/context/request-context';
import { invalid } from '../../common/errors';
import { chooseFromList } from '../organisation/structure';
import type { Prisma } from '../../generated/prisma/client';
import { BudgetsService } from './budgets.service';
import { ExpensesService } from './expenses.service';
import { BudgetDto, BudgetQueryDto, CancelDto, ExpenseDto, ExpenseQueryDto, NamedDto, PayDto, PettyBoxDto, PettyEntryDto, RecurringDto } from './finance.dto';
import { PettyCashService } from './petty-cash.service';
import { RecurringExpenses } from './recurring';

@ApiTags('Expenses')
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  @RequirePermissions('expenses.view')
  list(@Query() q: ExpenseQueryDto) {
    return this.expenses.list(q);
  }
  @Get('totals')
  @RequirePermissions('expenses.view')
  totals(@Query() q: ExpenseQueryDto) {
    return this.expenses.totals(q);
  }
  @Get('export')
  @RequirePermissions('expenses.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="expenses.csv"')
  export(@Query() q: ExpenseQueryDto) {
    return this.expenses.export(q);
  }
  @Get(':id')
  @RequirePermissions('expenses.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.expenses.get(id);
  }
  @Post()
  @RequirePermissions('expenses.create')
  create(@Body() dto: ExpenseDto) {
    return this.expenses.create(dto);
  }
  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermissions('expenses.view')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelDto) {
    return this.expenses.cancel(id, dto);
  }
  @Post(':id/pay')
  @HttpCode(204)
  @RequirePermissions('expenses.pay')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PayDto) {
    return this.expenses.pay(id, dto);
  }
}

@ApiTags('Budgets')
@Controller('budgets')
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Get()
  @RequirePermissions('budgets.view')
  list(@Query() q: BudgetQueryDto) {
    return this.budgets.list(q.year ?? new Date().getFullYear());
  }
  @Post()
  @RequirePermissions('finance.manage')
  create(@Body() dto: BudgetDto) {
    return this.budgets.save(null, dto);
  }
  @Patch(':id')
  @RequirePermissions('finance.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BudgetDto) {
    return this.budgets.save(id, dto);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('finance.manage')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.budgets.remove(id);
  }
}

@ApiTags('Petty cash')
@Controller('petty-cash')
@RequirePermissions('expenses.pay', 'finance.manage')
export class PettyCashController {
  constructor(private readonly petty: PettyCashService) {}

  @Get('balances')
  balances() {
    return this.petty.balances();
  }
  @Get(':id/entries')
  entries(@Param('id', ParseUUIDPipe) id: string, @Query() q: ListQueryDto) {
    return this.petty.entries(id, q);
  }
  @Post(':id/entries')
  @HttpCode(204)
  add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PettyEntryDto) {
    return this.petty.add(id, dto);
  }
}

const REF = { select: { id: true, name: true } } as const;
type Named = { name: string; code: string; description: string | null };
const named = (r: Named) => ({ Name: r.name, Code: r.code, Notes: r.description });
type Recurring = Prisma.RecurringExpenseGetPayload<{ include: { category: true; department: true; vendor: true } }>;
type Box = Prisma.PettyCashBoxGetPayload<{ include: { branch: true } }>;

const ExpenseCategories = recordsController({
  path: 'expense-categories', table: 'expenseCategory', noun: 'category', view: null, manage: 'finance.manage', Create: NamedDto, search: ['name', 'code'], sort: ['name', 'code'], describe: named,
  inUse: async (tx, id) => ({ 'waiting request': await tx.expense.count({ where: { categoryId: id, status: 'WAITING' } }), 'regular payment': await tx.recurringExpense.count({ where: { categoryId: id, status: 'ACTIVE' } }) }),
});
const Projects = recordsController({ path: 'projects', table: 'project', noun: 'project', view: null, manage: 'finance.manage', Create: NamedDto, search: ['name', 'code'], sort: ['name', 'code'], describe: named, inUse: async (tx, id) => ({ 'waiting request': await tx.expense.count({ where: { projectId: id, status: 'WAITING' } }) }) });
const Recurring = recordsController({
  path: 'recurring-expenses', table: 'recurringExpense', noun: 'regular payment', view: 'finance.manage', manage: 'finance.manage', Create: RecurringDto, search: ['name'], sort: ['name', 'nextOn'], include: { category: REF, department: REF, vendor: REF },
  describe: (r: Recurring) => ({ Name: r.name, Amount: naira(r.amount), Every: r.every.toLowerCase(), 'Next date': isoDay(r.nextOn), Category: r.category.name, Department: r.department.name, Supplier: r.vendor?.name }),
  show: (r: Recurring) => ({ ...r, amount: num(r.amount), nextOn: isoDay(r.nextOn) }),
  prepare: async (tx, dto: RecurringDto, organisationId, id) => {
    const active = { organisationId, status: 'ACTIVE' as const };
    if (dto.categoryId && !(await tx.expenseCategory.count({ where: { id: dto.categoryId, ...active } }))) throw chooseFromList('categoryId', 'category');
    if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, ...active } }))) throw chooseFromList('departmentId', 'department');
    if (dto.vendorId && !(await tx.vendor.count({ where: { id: dto.vendorId, ...active } }))) throw chooseFromList('vendorId', 'supplier');
    // A long-past date would create a pile of old expenses at once.
    if (dto.nextOn && toDay(dto.nextOn).getTime() < Date.now() - 31 * 86_400_000) throw invalid('Choose a date in the last month or later.', { nextOn: 'That is too long ago.' });
    const actor = RequestContext.actor();
    return { ...dto, ...(dto.nextOn && { nextOn: toDay(dto.nextOn), anchorDay: Number(dto.nextOn.slice(8)) }), ...(!id && { createdById: actor.userId, createdBy: actor.name }) };
  },
});
const PettyBoxes = recordsController({
  path: 'petty-cash-boxes', table: 'pettyCashBox', noun: 'petty cash box', view: 'finance.manage', manage: 'finance.manage', Create: PettyBoxDto, search: ['name', 'keeper'], sort: ['name'], include: { branch: REF },
  describe: (r: Box) => ({ Name: r.name, Branch: r.branch.name, 'Looked after by': r.keeper }),
  prepare: async (tx, dto: PettyBoxDto, organisationId) => {
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('branchId', 'branch');
    return { ...dto };
  },
  inUse: async (tx, id) => ({ 'naira': Math.round(num((await tx.pettyCashEntry.aggregate({ where: { boxId: id }, _sum: { amount: true } }))._sum.amount)) }),
});

@Module({
  controllers: [ExpensesController, BudgetsController, PettyCashController, ExpenseCategories, Projects, Recurring, PettyBoxes],
  providers: [ExpensesService, BudgetsService, PettyCashService, RecurringExpenses], exports: [ExpensesService, BudgetsService],
})
export class FinanceModule {}
