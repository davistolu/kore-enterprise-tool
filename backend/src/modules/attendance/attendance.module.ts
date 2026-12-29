import { Body, Controller, Get, Header, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AnyUser, RequirePermissions } from '../../common/decorators/access.decorators';
import { CorrectionDto, CorrectionQueryDto, CreateShiftDto, DayQueryDto, DecisionDto, RangeQueryDto, RulesDto, ShiftQueryDto, UpdateShiftDto } from './attendance.dto';
import { AttendanceService } from './attendance.service';
import { ShiftsService } from './shifts.service';

@ApiTags('Attendance')
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService, private readonly shifts: ShiftsService) {}

  @Get('today')
  @AnyUser()
  today() {
    return this.attendance.today();
  }

  @Get('days')
  @RequirePermissions('attendance.view')
  day(@Query() q: DayQueryDto) {
    return this.attendance.day(q);
  }

  @Get('totals')
  @RequirePermissions('attendance.view')
  totals(@Query() q: DayQueryDto) {
    return this.attendance.totals(q);
  }

  @Get('employees/:id')
  @RequirePermissions('attendance.view')
  employee(@Param('id', ParseUUIDPipe) id: string, @Query() q: RangeQueryDto) {
    return this.attendance.employee(id, q);
  }

  @Get('export')
  @RequirePermissions('attendance.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="attendance.csv"')
  export(@Query() q: RangeQueryDto) {
    return this.attendance.export(q);
  }

  @Get('corrections')
  @RequirePermissions('attendance.view')
  corrections(@Query() q: CorrectionQueryDto) {
    return this.attendance.corrections(q);
  }

  @Post('corrections')
  @RequirePermissions('attendance.correct')
  request(@Body() dto: CorrectionDto) {
    return this.attendance.requestCorrection(dto);
  }

  @Post('corrections/:id/decision')
  @HttpCode(204)
  @RequirePermissions('attendance.approve')
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.attendance.decide(id, dto);
  }

  @Get('rules')
  @RequirePermissions('attendance.manage')
  rules() {
    return this.shifts.rules();
  }

  @Put('rules/:branchId')
  @HttpCode(204)
  @RequirePermissions('attendance.manage')
  setRules(@Param('branchId', ParseUUIDPipe) branchId: string, @Body() dto: RulesDto) {
    return this.shifts.setRules(branchId, dto);
  }
}

@ApiTags('Shifts')
@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Get()
  @RequirePermissions('attendance.view', 'employees.update')
  list(@Query() q: ShiftQueryDto) {
    return this.shifts.list(q);
  }

  @Post()
  @RequirePermissions('attendance.manage')
  create(@Body() dto: CreateShiftDto) {
    return this.shifts.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('attendance.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateShiftDto) {
    return this.shifts.update(id, dto);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermissions('attendance.manage')
  async archive(@Param('id', ParseUUIDPipe) id: string) {
    await this.shifts.setArchived(id, true);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermissions('attendance.manage')
  async restore(@Param('id', ParseUUIDPipe) id: string) {
    await this.shifts.setArchived(id, false);
  }
}

@Module({ controllers: [AttendanceController, ShiftsController], providers: [AttendanceService, ShiftsService] , exports: [AttendanceService] })
export class AttendanceModule {}
