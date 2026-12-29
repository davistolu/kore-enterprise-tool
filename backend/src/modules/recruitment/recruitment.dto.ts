import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Day, Decimal, Email, Flag, Id, Ids, Money, Moment, Text, Whole } from '../../common/validation/fields';
import { EmploymentType, JobApplicationStatus, StageKind, VacancyStatus } from '../../generated/prisma/client';

export class VacancyQueryDto extends ListQueryDto {
  @Choice(VacancyStatus, { optional: true }) status?: VacancyStatus | null;
  @Id({ optional: true }) departmentId?: string | null;
}
export class CreateVacancyDto {
  @Text({ max: 120 }) title: string;
  @Id() branchId: string;
  @Id() departmentId: string;
  @Id({ optional: true }) positionId?: string | null;
  @Choice(EmploymentType) employmentType: EmploymentType;
  @Whole({ min: 1, max: 500 }) openings: number;
  @Text({ max: 8000 }) description: string;
  @Text({ optional: true, max: 8000 }) requirements?: string | null;
  @Money({ optional: true }) salaryFrom?: number | null;
  @Money({ optional: true }) salaryTo?: number | null;
  @Day({ optional: true }) closesOn?: string | null;
}
export class UpdateVacancyDto extends PartialType(CreateVacancyDto) {}
export class VacancyStatusDto {
  @Choice({ OPEN: 'OPEN', ON_HOLD: 'ON_HOLD', CLOSED: 'CLOSED' }) to: 'OPEN' | 'ON_HOLD' | 'CLOSED';
}
export class ApplicantDto {
  @Text({ max: 80 }) firstName: string;
  @Text({ max: 80 }) lastName: string;
  @Email() email: string;
  @Text({ optional: true, max: 30 }) phone?: string | null;
  @Text({ optional: true, max: 80 }) city?: string | null;
  @Text({ optional: true, max: 80 }) source?: string | null;
  @Text({ optional: true, max: 2000 }) summary?: string | null;
}
export class ApplyDto extends ApplicantDto {
  @Id() vacancyId: string;
  @Money({ optional: true }) expectedSalary?: number | null;
}
export class ApplicationQueryDto extends ListQueryDto {
  @Id({ optional: true }) vacancyId?: string | null;
  @Id({ optional: true }) stageId?: string | null;
  @Choice(JobApplicationStatus, { optional: true }) status?: JobApplicationStatus | null;
}
export class MoveDto {
  @Id() stageId: string;
  @Text({ optional: true, max: 500 }) note?: string | null;
}
export class NoteDto {
  @Text({ min: 2, max: 2000 }) text: string;
}
/** A message someone sent from their own email or phone, kept here so the team can see it. */
export class ContactDto {
  @Text({ max: 150 }) subject: string;
  @Text({ max: 5000 }) message: string;
}
export class CloseApplicationDto {
  @Choice({ REJECTED: 'REJECTED', WITHDRAWN: 'WITHDRAWN' }) outcome: 'REJECTED' | 'WITHDRAWN';
  @Text({ min: 3, max: 300 }) reason: string;
}
export class InterviewDto {
  @Text({ max: 120 }) title: string;
  @Moment() at: string;
  @Whole({ min: 10, max: 480 }) minutes: number;
  @Text({ max: 250, description: 'A room, address or video link.' }) place: string;
  @Ids({ max: 10 }) panel: string[];
}
export class FeedbackDto {
  @Whole({ min: 1, max: 5 }) score: number;
  @Flag() hire: boolean;
  @Text({ optional: true, max: 2000 }) strengths?: string | null;
  @Text({ optional: true, max: 2000 }) concerns?: string | null;
}
export class AssessmentDto {
  @Text({ max: 120 }) name: string;
  @Decimal({ min: 0, max: 9999 }) score: number;
  @Decimal({ min: 1, max: 9999 }) outOf: number;
  @Text({ optional: true, max: 1000 }) note?: string | null;
}
export class OfferDto {
  @Money({ min: 1 }) salary: number;
  @Day() startDate: string;
  @Day() replyBy: string;
  @Text({ optional: true, max: 3000 }) terms?: string | null;
}
export class OfferStatusDto {
  @Choice({ SENT: 'SENT', ACCEPTED: 'ACCEPTED', DECLINED: 'DECLINED', CANCELLED: 'CANCELLED' }) to: 'SENT' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
}
export class HireDto {
  @Day() startDate: string;
  @Id({ optional: true }) managerId?: string | null;
  @Id({ optional: true }) shiftId?: string | null;
}
export class StageDto {
  @Id({ optional: true }) id?: string | null;
  @Text({ max: 40 }) name: string;
  @Choice(StageKind) kind: StageKind;
}
export class StagesDto {
  @ApiProperty({ type: [StageDto] })
  @IsArray()
  @ArrayMinSize(3, { message: 'Keep at least 3 steps.' })
  @ArrayMaxSize(12, { message: 'Use 12 steps or fewer.' })
  @ValidateNested({ each: true })
  @Type(() => StageDto)
  stages: StageDto[];
}
