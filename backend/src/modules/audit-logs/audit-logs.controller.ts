import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { contains, ListQueryDto, orderBy, paginate } from '../../common/pagination';
import { toCsv } from '../../common/utils/csv';
import { Day, Id, Text } from '../../common/validation/fields';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from './audit.service';

export class AuditQueryDto extends ListQueryDto {
  @Day({ optional: true }) from?: string | null;
  @Day({ optional: true }) to?: string | null;
  @Id({ optional: true }) actorId?: string | null;
  @Text({ optional: true, max: 40, description: 'For example user, role or department.' }) targetType?: string | null;
  @Text({ optional: true, max: 60 }) targetId?: string | null;
}

const EXPORT_LIMIT = 10_000;

/** Read-only on purpose: there is no route that changes or removes an entry. */
@ApiTags('Audit log')
@Controller('audit-logs')
export class AuditLogsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('audit.view')
  list(@Query() q: AuditQueryDto) {
    const where = this.where(q);
    const order = orderBy<Prisma.AuditLogOrderByWithRelationInput>(q.sort, { createdAt: (d) => ({ createdAt: d }), actorName: (d) => ({ actorName: d }), action: (d) => ({ action: d }) }, 'createdAt:desc');
    return paginate(q, (page) => this.prisma.auditLog.findMany({ where, orderBy: order, ...page }), () => this.prisma.auditLog.count({ where }));
  }

  @Get('target-types')
  @RequirePermissions('audit.view')
  async targetTypes() {
    const rows = await this.prisma.auditLog.findMany({ where: { organisationId: RequestContext.actor().organisationId }, distinct: ['targetType'], select: { targetType: true }, orderBy: { targetType: 'asc' } });
    return rows.map((r) => r.targetType);
  }

  @Get('export')
  @RequirePermissions('audit.export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="audit-log.csv"')
  async export(@Query() q: AuditQueryDto) {
    const rows = await this.prisma.auditLog.findMany({ where: this.where(q), orderBy: { createdAt: 'desc' }, take: EXPORT_LIMIT });
    await this.audit.record(this.prisma, { action: 'audit.exported', targetType: 'audit_log', summary: `Downloaded ${rows.length} audit entries` });
    return toCsv(rows, [
      { header: 'When', value: (r) => r.createdAt },
      { header: 'Who', value: (r) => r.actorName },
      { header: 'What happened', value: (r) => r.summary },
      { header: 'Action', value: (r) => r.action },
      { header: 'Record', value: (r) => r.targetLabel },
      { header: 'Changes', value: (r) => (Array.isArray(r.changes) ? (r.changes as { field: string; from: string | null; to: string | null }[]).map((c) => `${c.field}: ${c.from ?? 'empty'} to ${c.to ?? 'empty'}`).join('; ') : '') },
      { header: 'IP address', value: (r) => r.ip },
    ]);
  }

  private where(q: AuditQueryDto): Prisma.AuditLogWhereInput {
    return {
      organisationId: RequestContext.actor().organisationId,
      actorId: q.actorId ?? undefined,
      targetType: q.targetType ?? undefined,
      targetId: q.targetId ?? undefined,
      createdAt: { gte: q.from ? new Date(`${q.from}T00:00:00Z`) : undefined, lt: q.to ? new Date(Date.parse(`${q.to}T00:00:00Z`) + 86_400_000) : undefined },
      ...(q.search && { OR: [{ summary: contains(q.search) }, { actorName: contains(q.search) }, { targetLabel: contains(q.search) }] }),
    };
  }
}
