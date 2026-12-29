import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { StructureQueryDto } from '../organisation/structure';
import { AccessService } from './access.service';
import { CreateDoorDto, CreateHoursDto, CreateRuleDto, CreateZoneDto, DoorEventQueryDto, DoorModeDto, DoorQueryDto, EndRuleDto, RuleQueryDto, UpdateDoorDto, UpdateHoursDto, UpdateZoneDto } from './doors.dto';
import { DoorsService } from './doors.service';

@ApiTags('Doors')
@Controller('doors')
export class DoorsController {
  constructor(private readonly doors: DoorsService) {}

  @Get()
  @RequirePermissions('doors.view')
  list(@Query() q: DoorQueryDto) {
    return this.doors.list(q);
  }

  @Get('controllers')
  @RequirePermissions('doors.manage')
  controllers(@Query() q: DoorQueryDto) {
    return this.doors.controllers(q.branchId ?? null);
  }

  @Get('events')
  @RequirePermissions('doors.view')
  events(@Query() q: DoorEventQueryDto) {
    return this.doors.history(q);
  }

  @Get(':id')
  @RequirePermissions('doors.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.doors.get(id);
  }

  @Post()
  @RequirePermissions('doors.manage')
  create(@Body() dto: CreateDoorDto) {
    return this.doors.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('doors.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDoorDto) {
    return this.doors.update(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('doors.manage')
  async archive(@Param('id', ParseUUIDPipe) id: string) {
    await this.doors.setArchived(id, true);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('doors.manage')
  async restore(@Param('id', ParseUUIDPipe) id: string) {
    await this.doors.setArchived(id, false);
  }

  @Post(':id/mode')
  @HttpCode(204)
  @RequirePermissions('doors.control')
  setMode(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DoorModeDto) {
    return this.doors.setMode(id, dto);
  }
}

@ApiTags('Doors')
@Controller('access-zones')
export class ZonesController {
  constructor(private readonly access: AccessService) {}

  @Get()
  @RequirePermissions('doors.view')
  list(@Query() q: DoorQueryDto) {
    return this.access.zones(q);
  }

  @Post()
  @RequirePermissions('doors.manage')
  create(@Body() dto: CreateZoneDto) {
    return this.access.saveZone(null, dto);
  }

  @Patch(':id')
  @RequirePermissions('doors.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateZoneDto) {
    return this.access.saveZone(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('doors.manage')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.access.archiveZone(id, true);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('doors.manage')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.access.archiveZone(id, false);
  }
}

@ApiTags('Doors')
@Controller('access-hours')
export class HoursController {
  constructor(private readonly access: AccessService) {}

  @Get()
  @RequirePermissions('doors.view')
  list(@Query() q: StructureQueryDto) {
    return this.access.hours(q);
  }

  @Post()
  @RequirePermissions('doors.manage')
  create(@Body() dto: CreateHoursDto) {
    return this.access.saveHours(null, dto);
  }

  @Patch(':id')
  @RequirePermissions('doors.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHoursDto) {
    return this.access.saveHours(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('doors.manage')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.access.archiveHours(id, true);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('doors.manage')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.access.archiveHours(id, false);
  }
}

@ApiTags('Doors')
@Controller('access-rules')
export class RulesController {
  constructor(private readonly access: AccessService) {}

  @Get()
  @RequirePermissions('doors.view')
  list(@Query() q: RuleQueryDto) {
    return this.access.rules(q);
  }

  @Post()
  @RequirePermissions('doors.grant')
  create(@Body() dto: CreateRuleDto) {
    return this.access.createRule(dto);
  }

  @Post(':id/end')
  @HttpCode(204)
  @RequirePermissions('doors.grant')
  end(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EndRuleDto) {
    return this.access.endRule(id, dto.reason);
  }
}

@Module({ controllers: [DoorsController, ZonesController, HoursController, RulesController], providers: [DoorsService, AccessService] })
export class DoorsModule {}
