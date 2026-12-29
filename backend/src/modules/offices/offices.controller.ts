import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public, RequirePermissions } from '../../common/decorators/access.decorators';
import { ReasonDto } from '../users/users.dto';
import { CommandDto, CreateOfficeDto, DeviceDto, LogQueryDto, PairDto, ProblemQueryDto, RenameOfficeDto, ResolveDto } from './offices.dto';
import { OfficesService } from './offices.service';

@ApiTags('Office servers')
@Controller('offices')
export class OfficesController {
  constructor(private readonly offices: OfficesService) {}

  @Get()
  @RequirePermissions('offices.view')
  list() {
    return this.offices.list();
  }

  /** Used by the office computer while it is being set up. The code is the proof. */
  @Post('pair')
  @HttpCode(200)
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  pair(@Body() dto: PairDto) {
    return this.offices.pair(dto);
  }

  @Get(':id')
  @RequirePermissions('offices.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.offices.get(id);
  }

  @Post()
  @RequirePermissions('offices.manage')
  create(@Body() dto: CreateOfficeDto) {
    return this.offices.create(dto);
  }

  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions('offices.manage')
  rename(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RenameOfficeDto) {
    return this.offices.rename(id, dto.name);
  }

  @Post(':id/pairing-code')
  @HttpCode(200)
  @RequirePermissions('offices.manage')
  newCode(@Param('id', ParseUUIDPipe) id: string) {
    return this.offices.newPairingCode(id);
  }

  @Post(':id/revoke')
  @HttpCode(204)
  @RequirePermissions('offices.manage')
  revoke(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.offices.revoke(id, dto.reason);
  }

  @Get(':id/commands')
  @RequirePermissions('offices.view')
  commands(@Param('id', ParseUUIDPipe) id: string) {
    return this.offices.commands(id);
  }

  @Post(':id/commands')
  @HttpCode(200)
  @RequirePermissions('offices.command')
  command(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CommandDto) {
    return this.offices.command(id, dto.name);
  }

  @Get(':id/devices')
  @RequirePermissions('offices.view')
  devices(@Param('id', ParseUUIDPipe) id: string) {
    return this.offices.devices(id);
  }

  @Patch(':id/devices/:deviceId')
  @RequirePermissions('offices.manage')
  updateDevice(@Param('id', ParseUUIDPipe) id: string, @Param('deviceId', ParseUUIDPipe) deviceId: string, @Body() dto: DeviceDto) {
    return this.offices.updateDevice(id, deviceId, dto);
  }

  @Get(':id/problems')
  @RequirePermissions('offices.review')
  problems(@Param('id', ParseUUIDPipe) id: string, @Query() q: ProblemQueryDto) {
    return this.offices.problems(id, q);
  }

  @Post(':id/problems/:eventId')
  @HttpCode(204)
  @RequirePermissions('offices.review')
  resolve(@Param('id', ParseUUIDPipe) id: string, @Param('eventId', ParseUUIDPipe) eventId: string, @Body() dto: ResolveDto) {
    return this.offices.resolve(id, eventId, dto);
  }

  @Get(':id/logs')
  @RequirePermissions('offices.view')
  logs(@Param('id', ParseUUIDPipe) id: string, @Query() q: LogQueryDto) {
    return this.offices.logs(id, q);
  }
}
