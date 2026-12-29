import { Body, Controller, Get, Global, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestContext } from '../../common/context/request-context';
import { AnyUser, RequirePermissions } from '../../common/decorators/access.decorators';
import { conflict, invalid, notFound } from '../../common/errors';
import { numOrNull } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit-logs/audit.service';
import { chooseFromList } from '../organisation/structure';
import { ApprovalsQueryDto, CreateApprovalRuleDto, DecideDto, UpdateApprovalRuleDto } from './approvals.dto';
import { ApprovalsService } from './approvals.service';

const RULE = { department: { select: { id: true, name: true } }, category: { select: { id: true, name: true } }, requesterRole: { select: { id: true, name: true } }, steps: { orderBy: { order: 'asc' }, include: { role: { select: { id: true, name: true } } } } } satisfies Prisma.ApprovalRuleInclude;
type Rule = Prisma.ApprovalRuleGetPayload<{ include: typeof RULE }>;
const stepName = (s: Rule['steps'][number]) => (s.approver === 'ROLE' ? s.role!.name : s.approver === 'MANAGER' ? 'Manager' : 'Head of department');
const describe = (r: Rule) => ({ Name: r.name, 'From amount': numOrNull(r.minAmount), Department: r.department?.name, Category: r.category?.name, 'Asked by': r.requesterRole?.name, Steps: r.steps.map(stepName).join(', then ') });

/** The rules that decide who approves what. */
@Injectable()
export class ApprovalRulesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list() {
    const rows = await this.prisma.approvalRule.findMany({ where: { organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' }, include: RULE, orderBy: [{ kind: 'asc' }, { minAmount: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }] });
    return rows.map(this.view);
  }

  save(id: string | null, dto: CreateApprovalRuleDto | UpdateApprovalRuleDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const before = id ? await tx.approvalRule.findFirst({ where: { id, organisationId, status: 'ACTIVE' }, include: RULE }) : null;
      if (id && !before) throw notFound('rule');
      await this.check(tx, organisationId, dto, before?.kind ?? dto.kind!);
      const { steps, ...rest } = dto;
      const data = { ...rest, kind: before?.kind ?? dto.kind! };
      const create = steps?.map((s, i) => ({ order: i + 1, approver: s.approver, roleId: s.approver === 'ROLE' ? s.roleId : null }));
      if (before && create) await tx.approvalRuleStep.deleteMany({ where: { ruleId: before.id } });
      const row = before
        ? await tx.approvalRule.update({ where: { id: before.id }, data: { ...data, ...(create && { steps: { create } }) }, include: RULE })
        : await tx.approvalRule.create({ data: { ...data, name: dto.name!, organisationId, steps: { create } }, include: RULE });
      const changes = this.audit.diff(before ? describe(before) : {}, describe(row));
      if (changes.length) await this.audit.record(tx, { action: before ? 'approval_rule.updated' : 'approval_rule.created', targetType: 'approval_rule', targetId: row.id, targetLabel: row.name, summary: `${before ? 'Changed' : 'Added'} the approval rule ${row.name}`, changes });
      return this.view(row);
    });
  }

  async remove(id: string) {
    const { organisationId } = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.approvalRule.findFirst({ where: { id, organisationId, status: 'ACTIVE' } });
      if (!r) throw notFound('rule');
      const others = await tx.approvalRule.count({ where: { organisationId, kind: r.kind, status: 'ACTIVE', id: { not: id } } });
      if (!others) throw conflict('This is the only rule for these requests. Add another before removing it.');
      await tx.approvalRule.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.record(tx, { action: 'approval_rule.removed', targetType: 'approval_rule', targetId: id, targetLabel: r.name, summary: `Removed the approval rule ${r.name}` });
    });
  }

  private async check(tx: Db, organisationId: string, dto: UpdateApprovalRuleDto, kind: string) {
    if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('departmentId', 'department');
    if (dto.categoryId && kind !== 'EXPENSE') throw invalid('Categories only apply to expenses.', { categoryId: 'Leave this empty.' });
    if (dto.categoryId && !(await tx.expenseCategory.count({ where: { id: dto.categoryId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('categoryId', 'category');
    const roles = [dto.requesterRoleId, ...(dto.steps ?? []).filter((s) => s.approver === 'ROLE').map((s) => s.roleId)];
    for (const [i, s] of (dto.steps ?? []).entries()) if (s.approver === 'ROLE' && !s.roleId) throw invalid('Choose a role for each step.', { [`steps.${i}.roleId`]: 'Choose a role.', steps: 'Choose a role for each step.' });
    for (const id of roles.filter((v): v is string => !!v)) if (!(await tx.role.count({ where: { id, organisationId } }))) throw chooseFromList('steps', 'role');
  }

  private view = (r: Rule) => ({ id: r.id, kind: r.kind, name: r.name, minAmount: numOrNull(r.minAmount), department: r.department, category: r.category, requesterRole: r.requesterRole, steps: r.steps.map((s) => ({ approver: s.approver, role: s.role, label: stepName(s) })) });
}

@ApiTags('Approvals')
@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  @AnyUser()
  list(@Query() q: ApprovalsQueryDto) {
    return this.approvals.list(q);
  }

  /** Open to anyone; the service checks this step is theirs. */
  @Post(':id/decision')
  @HttpCode(204)
  @AnyUser()
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideDto) {
    return this.approvals.decide(id, dto);
  }
}

@ApiTags('Approval rules')
@Controller('approval-rules')
@RequirePermissions('approvals.manage')
export class ApprovalRulesController {
  constructor(private readonly rules: ApprovalRulesService) {}

  @Get()
  list() {
    return this.rules.list();
  }
  @Post()
  create(@Body() dto: CreateApprovalRuleDto) {
    return this.rules.save(null, dto);
  }
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateApprovalRuleDto) {
    return this.rules.save(id, dto);
  }
  @Post(':id/remove')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.rules.remove(id);
  }
}

@Global()
@Module({ controllers: [ApprovalsController, ApprovalRulesController], providers: [ApprovalsService, ApprovalRulesService], exports: [ApprovalsService] })
export class ApprovalsModule {}
