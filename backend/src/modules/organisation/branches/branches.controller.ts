import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../../common/decorators/access.decorators';
import { CreateBranchDto, BranchQueryDto, UpdateBranchDto } from './branches.dto';
import { BranchesService } from './branches.service';

@ApiTags('Branches')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @RequirePermissions('organisation.view')
  list(@Query() q: BranchQueryDto) {
    return this.branches.list(q);
  }

  @Get('export')
  @RequirePermissions('organisation.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="branches.csv"')
  export(@Query() q: BranchQueryDto) {
    return this.branches.export(q);
  }

  @Get(':id')
  @RequirePermissions('organisation.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.branches.get(id);
  }

  @Post()
  @RequirePermissions('organisation.manage')
  create(@Body() dto: CreateBranchDto) {
    return this.branches.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('organisation.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBranchDto) {
    return this.branches.update(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('organisation.manage')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.branches.archive(id);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('organisation.manage')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.branches.restore(id);
  }
}
