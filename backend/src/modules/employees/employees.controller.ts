import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { ListQueryDto } from '../../common/pagination';
import { CreateEmployeeDto, EmployeeQueryDto, PrivateDetailsDto, StatusChangeDto, UpdateEmployeeDto } from './employees.dto';
import { EmployeesService } from './employees.service';

@ApiTags('Employees')
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermissions('employees.view')
  list(@Query() q: EmployeeQueryDto) {
    return this.employees.list(q);
  }

  @Get('options')
  @RequirePermissions('employees.view')
  options(@Query() q: ListQueryDto) {
    return this.employees.options(q.search);
  }

  @Get('export')
  @RequirePermissions('employees.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="employees.csv"')
  export(@Query() q: EmployeeQueryDto) {
    return this.employees.export(q);
  }

  @Get(':id')
  @RequirePermissions('employees.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.employees.get(id);
  }

  @Get(':id/history')
  @RequirePermissions('employees.view')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.employees.history(id);
  }

  @Get(':id/private')
  @RequirePermissions('employees.view_private')
  privateDetails(@Param('id', ParseUUIDPipe) id: string) {
    return this.employees.privateDetails(id);
  }

  @Post()
  @RequirePermissions('employees.create')
  create(@Body() dto: CreateEmployeeDto) {
    return this.employees.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('employees.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEmployeeDto) {
    return this.employees.update(id, dto);
  }

  @Patch(':id/private')
  @HttpCode(204)
  @RequirePermissions('employees.update')
  updatePrivate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PrivateDetailsDto) {
    return this.employees.updatePrivate(id, dto);
  }

  @Post(':id/status')
  @HttpCode(204)
  @RequirePermissions('employees.status')
  changeStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusChangeDto) {
    return this.employees.changeStatus(id, dto);
  }
}
