import { Body, Controller, Delete, Get, Header, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AnyUser, RequirePermissions } from '../../common/decorators/access.decorators';
import { ListQueryDto } from '../../common/pagination';
import { AdjustDto, AwayQueryDto, CancelLeaveDto, CreateLeaveTypeDto, HolidayDto, LeaveDatesDto, LeaveDecisionDto, LeaveQueryDto, LeaveRequestDto, LeaveTypeQueryDto, UpdateLeaveTypeDto, YearDto } from './leave.dto';
import { LeaveService } from './leave.service';
import { LeaveSetupService } from './leave-setup.service';

@ApiTags('Leave')
@Controller('leave')
export class LeaveController {
  constructor(private readonly leave: LeaveService, private readonly setup: LeaveSetupService) {}

  @Get()
  @RequirePermissions('leave.view')
  list(@Query() q: LeaveQueryDto) {
    return this.leave.list(q);
  }

  @Get('export')
  @RequirePermissions('leave.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="leave.csv"')
  export(@Query() q: LeaveQueryDto) {
    return this.leave.export(q);
  }

  @Get('away')
  @RequirePermissions('leave.view')
  away(@Query() q: AwayQueryDto) {
    return this.leave.away(q);
  }

  /** People the person asking may request leave for. */
  @Get('people')
  @RequirePermissions('leave.request')
  people(@Query() q: ListQueryDto) {
    return this.leave.people(q.search);
  }

  @Get('check')
  @RequirePermissions('leave.request')
  check(@Query() q: LeaveDatesDto) {
    return this.leave.check(q);
  }

  @Post()
  @RequirePermissions('leave.request')
  create(@Body() dto: LeaveRequestDto) {
    return this.leave.create(dto);
  }

  /** Open to managers whatever their role. The service checks it is their own team. */
  @Post(':id/decision')
  @HttpCode(204)
  @AnyUser()
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LeaveDecisionDto) {
    return this.leave.decide(id, dto);
  }

  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermissions('leave.view')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelLeaveDto) {
    return this.leave.cancel(id, dto);
  }

  @Get('employees/:id/balances')
  @RequirePermissions('leave.view')
  balances(@Param('id', ParseUUIDPipe) id: string, @Query() q: YearDto) {
    return this.leave.balances(id, q.year);
  }

  @Post('employees/:id/adjustments')
  @HttpCode(204)
  @RequirePermissions('leave.manage')
  adjust(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdjustDto) {
    return this.leave.adjust(id, dto);
  }

  @Get('holidays')
  @AnyUser()
  holidays(@Query() q: YearDto) {
    return this.setup.holidays(q.year ?? new Date().getFullYear());
  }

  @Post('holidays')
  @RequirePermissions('leave.manage')
  addHoliday(@Body() dto: HolidayDto) {
    return this.setup.addHoliday(dto);
  }

  @Delete('holidays/:id')
  @HttpCode(204)
  @RequirePermissions('leave.manage')
  removeHoliday(@Param('id', ParseUUIDPipe) id: string) {
    return this.setup.removeHoliday(id);
  }
}

@ApiTags('Leave types')
@Controller('leave-types')
export class LeaveTypesController {
  constructor(private readonly setup: LeaveSetupService) {}

  @Get()
  @AnyUser()
  list(@Query() q: LeaveTypeQueryDto) {
    return this.setup.types(q);
  }

  @Post()
  @RequirePermissions('leave.manage')
  create(@Body() dto: CreateLeaveTypeDto) {
    return this.setup.createType(dto);
  }

  @Patch(':id')
  @RequirePermissions('leave.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLeaveTypeDto) {
    return this.setup.updateType(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('leave.manage')
  async archive(@Param('id', ParseUUIDPipe) id: string) {
    await this.setup.setArchived(id, true);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('leave.manage')
  async restore(@Param('id', ParseUUIDPipe) id: string) {
    await this.setup.setArchived(id, false);
  }
}

@Module({ controllers: [LeaveController, LeaveTypesController], providers: [LeaveService, LeaveSetupService] })
export class LeaveModule {}
