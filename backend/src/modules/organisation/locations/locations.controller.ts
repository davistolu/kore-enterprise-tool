import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../../common/decorators/access.decorators';
import { CreateLocationDto, LocationQueryDto, UpdateLocationDto } from './locations.dto';
import { LocationsService } from './locations.service';

@ApiTags('Locations')
@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  @RequirePermissions('organisation.view')
  list(@Query() q: LocationQueryDto) {
    return this.locations.list(q);
  }

  @Get('export')
  @RequirePermissions('organisation.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="locations.csv"')
  export(@Query() q: LocationQueryDto) {
    return this.locations.export(q);
  }

  @Get(':id')
  @RequirePermissions('organisation.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.locations.get(id);
  }

  @Post()
  @RequirePermissions('organisation.manage')
  create(@Body() dto: CreateLocationDto) {
    return this.locations.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('organisation.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLocationDto) {
    return this.locations.update(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('organisation.manage')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.locations.archive(id);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('organisation.manage')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.locations.restore(id);
  }
}
