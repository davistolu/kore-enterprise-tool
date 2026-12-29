import { Body, Controller, Get, Header, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AnyUser, RequirePermissions } from '../../common/decorators/access.decorators';
import { EmployeesModule } from '../employees/employees.module';
import { ApplicationQueryDto, ApplyDto, AssessmentDto, CloseApplicationDto, ContactDto, CreateVacancyDto, FeedbackDto, HireDto, InterviewDto, MoveDto, NoteDto, OfferDto, OfferStatusDto, StagesDto, UpdateVacancyDto, VacancyQueryDto, VacancyStatusDto } from './recruitment.dto';
import { RecruitmentService } from './recruitment.service';

const Uuid = () => Param('id', ParseUUIDPipe);

@ApiTags('Vacancies')
@Controller('vacancies')
export class VacanciesController {
  constructor(private readonly hiring: RecruitmentService) {}

  @Get()
  @RequirePermissions('recruitment.view')
  list(@Query() q: VacancyQueryDto) {
    return this.hiring.vacancies(q);
  }
  /** Approvers may open it without the wider permission. The service checks. */
  @Get(':id')
  @AnyUser()
  get(@Uuid() id: string) {
    return this.hiring.vacancy(id);
  }
  @Post()
  @RequirePermissions('recruitment.manage')
  create(@Body() dto: CreateVacancyDto) {
    return this.hiring.createVacancy(dto);
  }
  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  update(@Uuid() id: string, @Body() dto: UpdateVacancyDto) {
    return this.hiring.updateVacancy(id, dto);
  }
  @Post(':id/submit')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  submit(@Uuid() id: string) {
    return this.hiring.submitVacancy(id);
  }
  @Post(':id/status')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  status(@Uuid() id: string, @Body() dto: VacancyStatusDto) {
    return this.hiring.setVacancyStatus(id, dto);
  }
}

@ApiTags('Recruitment')
@Controller('recruitment')
export class RecruitmentController {
  constructor(private readonly hiring: RecruitmentService) {}

  @Get('overview')
  @RequirePermissions('recruitment.view')
  overview() {
    return this.hiring.overview();
  }
  @Get('my-interviews')
  @AnyUser()
  mine() {
    return this.hiring.myInterviews();
  }
  @Get('stages')
  @RequirePermissions('recruitment.view')
  stages() {
    return this.hiring.stages();
  }
  @Put('stages')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  saveStages(@Body() dto: StagesDto) {
    return this.hiring.saveStages(dto);
  }
}

/** Reading is open to interviewers too; the service only finds what a person may see. */
@ApiTags('Applications')
@Controller('applications')
export class ApplicationsController {
  constructor(private readonly hiring: RecruitmentService) {}

  @Get()
  @RequirePermissions('recruitment.view')
  list(@Query() q: ApplicationQueryDto) {
    return this.hiring.applications(q);
  }
  @Get(':id')
  @AnyUser()
  @Header('Cache-Control', 'private, no-store')
  get(@Uuid() id: string) {
    return this.hiring.application(id);
  }
  @Post()
  @RequirePermissions('recruitment.manage')
  create(@Body() dto: ApplyDto) {
    return this.hiring.apply(dto);
  }
  @Post(':id/move')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  move(@Uuid() id: string, @Body() dto: MoveDto) {
    return this.hiring.move(id, dto);
  }
  @Post(':id/notes')
  @HttpCode(204)
  @RequirePermissions('recruitment.view')
  note(@Uuid() id: string, @Body() dto: NoteDto) {
    return this.hiring.note(id, dto.text);
  }
  @Post(':id/messages')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  message(@Uuid() id: string, @Body() dto: ContactDto) {
    return this.hiring.contacted(id, dto);
  }
  @Post(':id/close')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  close(@Uuid() id: string, @Body() dto: CloseApplicationDto) {
    return this.hiring.close(id, dto);
  }
  @Post(':id/interviews')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  plan(@Uuid() id: string, @Body() dto: InterviewDto) {
    return this.hiring.plan(id, dto);
  }
  @Post(':id/assessments')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  assess(@Uuid() id: string, @Body() dto: AssessmentDto) {
    return this.hiring.assess(id, dto);
  }
  @Post(':id/offers')
  @RequirePermissions('recruitment.pay')
  offer(@Uuid() id: string, @Body() dto: OfferDto) {
    return this.hiring.offer(id, dto);
  }
  @Post(':id/hire')
  @RequirePermissions('employees.create')
  hire(@Uuid() id: string, @Body() dto: HireDto) {
    return this.hiring.hire(id, dto);
  }
}

@ApiTags('Applications')
@Controller()
export class InterviewsController {
  constructor(private readonly hiring: RecruitmentService) {}

  @Post('interviews/:id/feedback')
  @HttpCode(204)
  @AnyUser()
  feedback(@Uuid() id: string, @Body() dto: FeedbackDto) {
    return this.hiring.feedback(id, dto);
  }
  @Post('interviews/:id/cancel')
  @HttpCode(204)
  @RequirePermissions('recruitment.manage')
  cancel(@Uuid() id: string) {
    return this.hiring.cancelInterview(id);
  }
  @Post('offers/:id/status')
  @HttpCode(204)
  @RequirePermissions('recruitment.pay')
  offer(@Uuid() id: string, @Body() dto: OfferStatusDto) {
    return this.hiring.setOffer(id, dto);
  }
  @Get('offers/:id/letter')
  @RequirePermissions('recruitment.pay')
  @Header('Cache-Control', 'private, no-store')
  letter(@Uuid() id: string) {
    return this.hiring.letter(id);
  }
}

@Module({ imports: [EmployeesModule], controllers: [VacanciesController, RecruitmentController, ApplicationsController, InterviewsController], providers: [RecruitmentService] })
export class RecruitmentModule {}
