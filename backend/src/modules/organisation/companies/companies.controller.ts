import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../../common/decorators/access.decorators';
import { CreateCompanyDto, CompanyQueryDto, UpdateCompanyDto } from './companies.dto';
import { CompaniesService } from './companies.service';

@ApiTags('Companies')
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  @RequirePermissions('organisation.view')
  list(@Query() q: CompanyQueryDto) {
    return this.companies.list(q);
  }

  @Get('export')
  @RequirePermissions('organisation.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="companies.csv"')
  export(@Query() q: CompanyQueryDto) {
    return this.companies.export(q);
  }

  @Get(':id')
  @RequirePermissions('organisation.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.companies.get(id);
  }

  @Post()
  @RequirePermissions('organisation.manage')
  create(@Body() dto: CreateCompanyDto) {
    return this.companies.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('organisation.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCompanyDto) {
    return this.companies.update(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('organisation.manage')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.companies.archive(id);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('organisation.manage')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.companies.restore(id);
  }
}
