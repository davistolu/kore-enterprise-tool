import { Body, Controller, Delete, Get, Header, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { ListQueryDto } from '../../common/pagination';
import { recordsController } from '../../common/records';
import { invalid } from '../../common/errors';
import { num } from '../../common/values';
import type { SalaryComponent } from '../../generated/prisma/client';
import { fileOf } from '../files/files.module';
import { ComponentDto, ExtraDto, PaidDto, RunDto, SalaryDto, SalaryQueryDto } from './payroll.dto';
import { PayrollService } from './payroll.service';

const Private = () => Header('Cache-Control', 'private, no-store');

@ApiTags('Payroll')
@Controller('payroll')
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get('salaries')
  @RequirePermissions('payroll.view')
  @Private()
  salaries(@Query() q: SalaryQueryDto) {
    return this.payroll.salaries(q);
  }
  @Get('salaries/:id')
  @RequirePermissions('payroll.view')
  @Private()
  salary(@Param('id', ParseUUIDPipe) id: string) {
    return this.payroll.salary(id);
  }
  @Post('salaries/:id')
  @HttpCode(204)
  @RequirePermissions('payroll.manage')
  setSalary(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SalaryDto) {
    return this.payroll.setSalary(id, dto);
  }
  @Get('runs')
  @RequirePermissions('payroll.view')
  @Private()
  runs(@Query() q: ListQueryDto) {
    return this.payroll.runs(q);
  }
  @Post('runs')
  @RequirePermissions('payroll.manage')
  create(@Body() dto: RunDto) {
    return this.payroll.createRun(dto);
  }
  @Get('runs/:id')
  @RequirePermissions('payroll.view')
  @Private()
  run(@Param('id', ParseUUIDPipe) id: string) {
    return this.payroll.run(id);
  }
  @Get('runs/:id/payslips')
  @RequirePermissions('payroll.view')
  @Private()
  slips(@Param('id', ParseUUIDPipe) id: string, @Query() q: ListQueryDto) {
    return this.payroll.slips(id, q);
  }
  @Get('runs/:id/bank')
  @RequirePermissions('payroll.pay')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="salaries.csv"')
  @Private()
  bank(@Param('id', ParseUUIDPipe) id: string) {
    return this.payroll.bankList(id);
  }
  @Post('runs/:id/calculate')
  @HttpCode(204)
  @RequirePermissions('payroll.manage')
  calculate(@Param('id', ParseUUIDPipe) id: string) {
    return this.payroll.recalculate(id);
  }
  @Post('runs/:id/extras')
  @HttpCode(204)
  @RequirePermissions('payroll.manage')
  addExtra(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExtraDto) {
    return this.payroll.addExtra(id, dto);
  }
  @Delete('runs/:id/extras/:extraId')
  @HttpCode(204)
  @RequirePermissions('payroll.manage')
  removeExtra(@Param('id', ParseUUIDPipe) id: string, @Param('extraId', ParseUUIDPipe) extraId: string) {
    return this.payroll.removeExtra(id, extraId);
  }
  @Post('runs/:id/submit')
  @HttpCode(204)
  @RequirePermissions('payroll.manage')
  submit(@Param('id', ParseUUIDPipe) id: string) {
    return this.payroll.submit(id);
  }
  @Post('runs/:id/paid')
  @HttpCode(204)
  @RequirePermissions('payroll.pay')
  paid(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PaidDto) {
    return this.payroll.markPaid(id, dto);
  }
}

@ApiTags('Payslips')
@Controller('payslips')
@RequirePermissions('payslips.view', 'payroll.view')
export class PayslipsController {
  constructor(private readonly payroll: PayrollService) {}

  @Get('mine')
  @Private()
  mine() {
    return this.payroll.mine();
  }
  @Get(':id/pdf')
  @Private()
  async pdf(@Param('id', ParseUUIDPipe) id: string) {
    const { name, body } = await this.payroll.pdf(id);
    return fileOf(body, { name, type: 'application/pdf' });
  }
}

const Components = recordsController({
  path: 'salary-components', table: 'salaryComponent', noun: 'part of pay', view: 'payroll.view', manage: 'payroll.manage', Create: ComponentDto, search: ['name', 'code'], sort: ['name', 'code'],
  describe: (c: SalaryComponent) => ({ Name: c.name, Code: c.code, Kind: c.kind === 'EARNING' ? 'Added to pay' : 'Taken off', Worked: c.calculation === 'FIXED' ? 'Fixed amount' : 'Percent of basic pay', Usual: num(c.usual), Everyone: c.forEveryone }),
  show: (c: SalaryComponent) => ({ ...c, usual: num(c.usual) }),
  prepare: async (tx, dto: ComponentDto, _org, id) => {
    const old = id ? await tx.salaryComponent.findUnique({ where: { id } }) : null;
    if ((dto.calculation ?? old?.calculation) === 'PERCENT_OF_BASIC' && (dto.usual ?? num(old?.usual)) > 100) throw invalid('A percentage can’t be more than 100.', { usual: 'Must be 100 or less.' });
    return { ...dto };
  },
});

@Module({ controllers: [PayrollController, PayslipsController, Components], providers: [PayrollService] })
export class PayrollModule {}
