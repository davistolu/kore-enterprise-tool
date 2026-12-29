import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../../common/decorators/access.decorators';
import { CreatePositionDto, PositionQueryDto, UpdatePositionDto } from './positions.dto';
import { PositionsService } from './positions.service';

@ApiTags('Positions')
@Controller('positions')
export class PositionsController {
  constructor(private readonly positions: PositionsService) {}

  @Get()
  @RequirePermissions('organisation.view')
  list(@Query() q: PositionQueryDto) {
    return this.positions.list(q);
  }

  @Get('export')
  @RequirePermissions('organisation.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="positions.csv"')
  export(@Query() q: PositionQueryDto) {
    return this.positions.export(q);
  }

  @Get(':id')
  @RequirePermissions('organisation.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.positions.get(id);
  }

  @Post()
  @RequirePermissions('positions.manage')
  create(@Body() dto: CreatePositionDto) {
    return this.positions.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('positions.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePositionDto) {
    return this.positions.update(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('positions.manage')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.positions.archive(id);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('positions.manage')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.positions.restore(id);
  }
}
