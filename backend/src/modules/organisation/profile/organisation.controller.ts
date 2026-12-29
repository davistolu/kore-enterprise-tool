import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { ApiProperty, PartialType } from '@nestjs/swagger';
import { RequestContext } from '../../../common/context/request-context';
import { AnyUser, RequirePermissions } from '../../../common/decorators/access.decorators';
import { invalid } from '../../../common/errors';
import { Email, Text } from '../../../common/validation/fields';
import { PrismaService } from '../../../database/prisma.service';
import type { Organisation } from '../../../generated/prisma/client';
import { EventBus } from '../../../infrastructure/events/event-bus';
import { AuditService } from '../../audit-logs/audit.service';

export class OrganisationDto {
  @Text({ max: 120 }) name: string;
  @Text({ optional: true, max: 160 }) legalName?: string | null;
  @Email({ optional: true }) email?: string | null;
  @Text({ optional: true, max: 30 }) phone?: string | null;
  @Text({ optional: true, max: 200 }) website?: string | null;
  @Text({ optional: true, max: 250 }) address?: string | null;
  @Text({ optional: true, max: 80 }) city?: string | null;
  @Text({ max: 80 }) country: string;
  @ApiProperty({ example: 'NGN' })
  @Matches(/^[A-Z]{3}$/, { message: 'Use a 3-letter currency code, such as NGN.' })
  currency: string;
  @Text({ max: 60, example: 'Africa/Lagos' }) timezone: string;
  @Email({ optional: true, description: 'Shown to staff on the help page.' }) supportEmail?: string | null;
}
export class UpdateOrganisationDto extends PartialType(OrganisationDto) {}

const describe = (o: Organisation) => ({ Name: o.name, 'Legal name': o.legalName, Email: o.email, Phone: o.phone, Website: o.website, Address: o.address, City: o.city, Country: o.country, Currency: o.currency, 'Time zone': o.timezone, 'Support email': o.supportEmail });

@ApiTags('Organisation')
@Controller('organisation')
export class OrganisationController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  @Get()
  @AnyUser()
  get() {
    return this.prisma.organisation.findUniqueOrThrow({ where: { id: RequestContext.actor().organisationId } });
  }

  /** Counts for the overview page. */
  @Get('summary')
  @RequirePermissions('organisation.view')
  async summary() {
    const where = { organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' as const };
    const [companies, branches, locations, departments, positions] = await Promise.all([
      this.prisma.company.count({ where }), this.prisma.branch.count({ where }), this.prisma.location.count({ where }), this.prisma.department.count({ where }), this.prisma.position.count({ where }),
    ]);
    return { companies, branches, locations, departments, positions };
  }

  /** Everything needed to draw the structure chart, active records only. */
  @Get('structure')
  @RequirePermissions('organisation.view')
  async structure() {
    const where = { organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' as const };
    const [companies, departments] = await Promise.all([
      this.prisma.company.findMany({ where, select: { id: true, name: true, kind: true, parentId: true, branches: { where: { status: 'ACTIVE' }, select: { id: true, name: true, city: true, isHeadOffice: true }, orderBy: { name: 'asc' } } }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] }),
      this.prisma.department.findMany({ where, select: { id: true, name: true, code: true, parentId: true, companyId: true, head: { select: { firstName: true, lastName: true } }, _count: { select: { positions: { where: { status: 'ACTIVE' } }, users: true } } }, orderBy: { name: 'asc' } }),
    ]);
    return { companies, departments };
  }

  @Patch()
  @RequirePermissions('organisation.manage')
  async update(@Body() dto: UpdateOrganisationDto) {
    if (dto.timezone) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: dto.timezone });
      } catch {
        throw invalid('That time zone isn’t recognised.', { timezone: 'Use a name such as Africa/Lagos.' });
      }
    }
    const { organisationId: id } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.organisation.findUniqueOrThrow({ where: { id } });
      const after = await tx.organisation.update({ where: { id }, data: dto });
      const changes = this.audit.diff(describe(before), describe(after));
      if (changes.length) {
        await this.audit.record(tx, { action: 'organisation.updated', targetType: 'organisation', targetId: id, targetLabel: after.name, summary: 'Edited the organisation profile', changes });
        await this.events.publish(tx, 'office.refresh', id, { kind: 'office', ids: null });
      }
      return after;
    });
  }
}
