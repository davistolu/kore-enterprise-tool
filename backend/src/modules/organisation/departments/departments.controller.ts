import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../../common/decorators/access.decorators';
import { CreateDepartmentDto, DepartmentQueryDto, UpdateDepartmentDto } from './departments.dto';
import { DepartmentsService } from './departments.service';

@ApiTags('Departments')
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @RequirePermissions('organisation.view')
  list(@Query() q: DepartmentQueryDto) {
    return this.departments.list(q);
  }

  @Get('export')
  @RequirePermissions('organisation.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="departments.csv"')
  export(@Query() q: DepartmentQueryDto) {
    return this.departments.export(q);
  }

  @Get(':id')
  @RequirePermissions('organisation.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.get(id);
  }

  @Post()
  @RequirePermissions('departments.manage')
  create(@Body() dto: CreateDepartmentDto) {
    return this.departments.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('departments.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDepartmentDto) {
    return this.departments.update(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('departments.manage')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.archive(id);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('departments.manage')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.restore(id);
  }
}
