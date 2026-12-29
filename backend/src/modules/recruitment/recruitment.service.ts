import { Injectable, type OnModuleInit } from '@nestjs/common';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, orderBy, paginate } from '../../common/pagination';
import { within } from '../../common/scope';
import { dayOrNull, isoDay, naira, nameOf, nextNumber, num, numOrNull, toDay } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { type ApplicationEventKind, Prisma } from '../../generated/prisma/client';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit-logs/audit.service';
import { EmployeesService } from '../employees/employees.service';
import { Attachments } from '../files/files.module';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';
import type { ApplicationQueryDto, ApplyDto, AssessmentDto, CloseApplicationDto, ContactDto, CreateVacancyDto, FeedbackDto, HireDto, InterviewDto, MoveDto, OfferDto, OfferStatusDto, StagesDto, UpdateVacancyDto, VacancyQueryDto, VacancyStatusDto } from './recruitment.dto';

const REF = { select: { id: true, name: true } } as const;
const PERSON = { select: { id: true, firstName: true, lastName: true } } as const;
const VACANCY = { branch: REF, department: REF, position: { select: { id: true, title: true } }, _count: { select: { applications: true } } } satisfies Prisma.VacancyInclude;
type VacancyRow = Prisma.VacancyGetPayload<{ include: typeof VACANCY }>;
const LISTED = { applicant: true, stage: true, vacancy: { select: { id: true, number: true, title: true, status: true, departmentId: true } } } satisfies Prisma.JobApplicationInclude;
type Listed = Prisma.JobApplicationGetPayload<{ include: typeof LISTED }>;
const COLUMNS = { own: 'createdById', department: 'departmentId', branch: 'branchId' };

@Injectable()
export class RecruitmentService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly notifications: NotificationsService,
    private readonly attachments: Attachments,
    private readonly employees: EmployeesService,
  ) {}

  onModuleInit() {
    this.approvals.on('VACANCY', async (tx, a) => void (await tx.vacancy.update({ where: { id: a.subjectId }, data: { status: 'OPEN', openedAt: new Date() } })), async (tx, a) => void (await tx.vacancy.update({ where: { id: a.subjectId }, data: { status: 'DRAFT' } })));
    this.approvals.on('OFFER', async (tx, a) => {
      const o = await tx.jobOffer.update({ where: { id: a.subjectId }, data: { status: 'APPROVED' } });
      await this.event(tx, o.applicationId, 'OFFER', 'Offer approved', null, 'Approvals');
    }, async (tx, a, note) => {
      const o = await tx.jobOffer.update({ where: { id: a.subjectId }, data: { status: 'CANCELLED' } });
      await this.event(tx, o.applicationId, 'OFFER', 'Offer turned down by the approver', note, 'Approvals');
    });
    this.attachments.register('application', async (actor, id) => {
      const a = await this.find(id).catch(() => null);
      return a && { change: actor.permissions.has('recruitment.manage'), label: nameOf(a.applicant) };
    });
  }

  // ---- Vacancies

  async vacancies(q: VacancyQueryDto) {
    const actor = RequestContext.actor();
    const where: Prisma.VacancyWhereInput = { AND: [within(actor, 'recruitment.view', COLUMNS), { status: q.status ?? undefined, departmentId: q.departmentId ?? undefined }, q.search ? { OR: [{ title: contains(q.search) }, { number: contains(q.search) }] } : {}] };
    const page = await paginate(q, (p) => this.prisma.vacancy.findMany({ where, include: VACANCY, orderBy: orderBy<Prisma.VacancyOrderByWithRelationInput>(q.sort, { number: (d) => ({ number: d }), title: (d) => ({ title: d }), closesOn: (d) => ({ closesOn: d }) }, 'number:desc'), ...p }), () => this.prisma.vacancy.count({ where }));
    const hired = new Map((await this.prisma.jobApplication.groupBy({ by: ['vacancyId'], where: { vacancyId: { in: page.data.map((v) => v.id) }, status: 'HIRED' }, _count: true })).map((r) => [r.vacancyId, r._count]));
    return { ...page, data: page.data.map((v) => this.vacancyView(actor, v, hired.get(v.id) ?? 0)) };
  }

  private async findVacancy(id: string, db: Db = this.prisma): Promise<VacancyRow> {
    const actor = RequestContext.actor();
    const v = await db.vacancy.findFirst({ where: { id, organisationId: actor.organisationId }, include: VACANCY });
    const seen = v && ((actor.permissions.has('recruitment.view') && (await db.vacancy.count({ where: { AND: [{ id }, within(actor, 'recruitment.view', COLUMNS)] } })) > 0) || (await this.approvals.involves(id, db)));
    if (!v || !seen) throw notFound('vacancy');
    return v;
  }

  async vacancy(id: string) {
    const actor = RequestContext.actor();
    const v = await this.findVacancy(id);
    const [stages, hired, active] = await Promise.all([this.stages(), this.prisma.jobApplication.count({ where: { vacancyId: id, status: 'HIRED' } }), this.prisma.jobApplication.groupBy({ by: ['stageId'], where: { vacancyId: id, status: 'ACTIVE' }, _count: true })]);
    return {
      ...this.vacancyView(actor, v, hired), description: v.description, requirements: v.requirements, approvals: await this.approvals.trail(id),
      stages: stages.map((s) => ({ ...s, count: active.find((x) => x.stageId === s.id)?._count ?? 0 })),
    };
  }

  /** The salary range is left out for anyone who can't make offers, rather than hidden on the screen. */
  private vacancyView = (actor: Actor, v: VacancyRow, hired: number) => ({
    id: v.id, number: v.number, title: v.title, branch: v.branch, department: v.department, position: v.position, employmentType: v.employmentType, openings: v.openings, closesOn: isoDay(v.closesOn), status: v.status, openedAt: v.openedAt, createdBy: v.createdBy, applicants: v._count.applications, hired,
    ...(actor.permissions.has('recruitment.pay') && { salaryFrom: numOrNull(v.salaryFrom), salaryTo: numOrNull(v.salaryTo) }),
  });

  private async checkVacancy(tx: Db, dto: UpdateVacancyDto) {
    const { organisationId, permissions } = RequestContext.actor();
    const active = { organisationId, status: 'ACTIVE' as const };
    if (dto.branchId && !(await tx.branch.count({ where: { id: dto.branchId, ...active } }))) throw chooseFromList('branchId', 'branch');
    if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, ...active } }))) throw chooseFromList('departmentId', 'department');
    if (dto.positionId && !(await tx.position.count({ where: { id: dto.positionId, ...active } }))) throw chooseFromList('positionId', 'position');
    if ((dto.salaryFrom || dto.salaryTo) && !permissions.has('recruitment.pay')) throw forbidden('You can’t set the salary range.');
    if (dto.salaryFrom && dto.salaryTo && dto.salaryFrom > dto.salaryTo) throw invalid('The highest salary is below the lowest.', { salaryTo: 'Must be the same or more.' });
  }

  createVacancy(dto: CreateVacancyDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await this.checkVacancy(tx, dto);
      const v = await tx.vacancy.create({ data: { ...dto, closesOn: dayOrNull(dto.closesOn), organisationId: actor.organisationId, number: await nextNumber(tx, actor.organisationId, 'VAC'), createdById: actor.userId, createdBy: actor.name } });
      await this.audit.record(tx, { action: 'vacancy.created', targetType: 'vacancy', targetId: v.id, targetLabel: `${v.number} ${v.title}`, summary: `Added the vacancy ${v.title}` });
      return { id: v.id, number: v.number };
    });
  }

  async updateVacancy(id: string, dto: UpdateVacancyDto) {
    await this.prisma.$transaction(async (tx) => {
      const v = await this.findVacancy(id, tx);
      if (v.status === 'WAITING') throw conflict('This is waiting for approval. Wait for the answer before editing it.');
      if (v.status === 'CLOSED') throw conflict('This vacancy is closed.');
      await this.checkVacancy(tx, dto);
      // Approval was given for a number of people, so asking for more has to be approved again.
      if (v.status !== 'DRAFT' && dto.openings && dto.openings > v.openings) throw conflict('More people need a new approval. Add another vacancy for them.', { openings: 'Can’t go up after approval.' });
      const row = await tx.vacancy.update({ where: { id }, data: { ...dto, closesOn: dayOrNull(dto.closesOn) } });
      const d = (x: typeof row) => ({ Title: x.title, 'People needed': x.openings, 'Closes on': isoDay(x.closesOn), Description: x.description.slice(0, 200) });
      await this.audit.record(tx, { action: 'vacancy.updated', targetType: 'vacancy', targetId: id, targetLabel: `${row.number} ${row.title}`, summary: `Edited the vacancy ${row.title}`, changes: this.audit.diff(d(v), d(row)) });
    });
  }

  async submitVacancy(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const v = await this.findVacancy(id, tx);
      const { count } = await tx.vacancy.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'WAITING' } });
      if (!count) throw conflict('This was already sent for approval.');
      await this.approvals.start(tx, { kind: 'VACANCY', subjectId: id, title: `${v.number}: ${v.title}`, detail: `${v.openings} needed in ${v.department.name}`, link: `/recruitment/vacancies/${id}`, departmentId: v.departmentId });
      await this.audit.record(tx, { action: 'vacancy.sent', targetType: 'vacancy', targetId: id, targetLabel: `${v.number} ${v.title}`, summary: `Asked for approval to hire ${v.title}` });
    });
  }

  async setVacancyStatus(id: string, dto: VacancyStatusDto) {
    await this.prisma.$transaction(async (tx) => {
      const v = await this.findVacancy(id, tx);
      const from = { OPEN: ['ON_HOLD', 'CLOSED'], ON_HOLD: ['OPEN'], CLOSED: ['OPEN', 'ON_HOLD', 'DRAFT'] }[dto.to] as VacancyRow['status'][];
      if (dto.to === 'OPEN' && !v.openedAt) throw conflict('This has to be approved first.');
      const { count } = await tx.vacancy.updateMany({ where: { id, status: { in: from } }, data: { status: dto.to } });
      if (!count) throw conflict('That isn’t possible right now.');
      await this.audit.record(tx, { action: 'vacancy.status_changed', targetType: 'vacancy', targetId: id, targetLabel: `${v.number} ${v.title}`, summary: `${{ OPEN: 'Reopened', ON_HOLD: 'Paused', CLOSED: 'Closed' }[dto.to]} the vacancy ${v.title}` });
    });
  }

  // ---- Steps

  async stages() {
    const rows = await this.prisma.recruitmentStage.findMany({ where: { organisationId: RequestContext.actor().organisationId }, orderBy: { order: 'asc' } });
    return rows.map((s) => ({ id: s.id, name: s.name, kind: s.kind }));
  }

  async saveStages(dto: StagesDto) {
    const { organisationId } = RequestContext.actor();
    const kinds = dto.stages.map((s) => s.kind);
    if (kinds[0] !== 'APPLIED' || kinds.at(-2) !== 'OFFER' || kinds.at(-1) !== 'HIRED' || (['APPLIED', 'OFFER', 'HIRED'] as const).some((k) => kinds.filter((x) => x === k).length !== 1)) throw invalid('Start with applied, and end with offer and then hired.', { stages: 'Start with applied, and end with offer and then hired.' });
    await this.prisma.$transaction(async (tx) => {
      const now = await tx.recruitmentStage.findMany({ where: { organisationId }, include: { _count: { select: { applications: true } } }, orderBy: { order: 'asc' } });
      const keep = new Set(dto.stages.map((s) => s.id));
      const gone = now.filter((s) => !keep.has(s.id));
      const used = gone.find((s) => s._count.applications);
      if (used) throw conflict(`${used._count.applications} ${used._count.applications === 1 ? 'person is' : 'people are'} on “${used.name}”. Move them first.`);
      await tx.recruitmentStage.deleteMany({ where: { id: { in: gone.map((s) => s.id) } } });
      for (const [order, s] of dto.stages.entries()) {
        const old = now.find((x) => x.id === s.id);
        if (s.id && !old) throw invalid('Reload and try again.');
        if (old) await tx.recruitmentStage.update({ where: { id: old.id }, data: { name: s.name, kind: s.kind, order } });
        else await tx.recruitmentStage.create({ data: { organisationId, name: s.name, kind: s.kind, order } });
      }
      await this.audit.record(tx, { action: 'recruitment.steps_changed', targetType: 'recruitment', summary: 'Changed the hiring steps', changes: this.audit.diff({ Steps: now.map((s) => s.name).join(', ') }, { Steps: dto.stages.map((s) => s.name).join(', ') }) });
    });
  }

  // ---- Applications

  /** Anyone allowed to see the vacancy, and anyone on an interview panel for this person. */
  private seen(actor: Actor): Prisma.JobApplicationWhereInput {
    const panel: Prisma.JobApplicationWhereInput = { interviews: { some: { status: { not: 'CANCELLED' }, panel: { some: { userId: actor.userId } } } } };
    return { vacancy: { organisationId: actor.organisationId }, OR: [...(actor.permissions.has('recruitment.view') ? [{ vacancy: within(actor, 'recruitment.view', COLUMNS) as Prisma.VacancyWhereInput }] : []), panel] };
  }

  private async find(id: string, db: Db = this.prisma): Promise<Listed> {
    const a = await db.jobApplication.findFirst({ where: { AND: [{ id }, this.seen(RequestContext.actor())] }, include: LISTED });
    if (!a) throw notFound('applicant');
    return a;
  }

  async applications(q: ApplicationQueryDto) {
    const where: Prisma.JobApplicationWhereInput = {
      AND: [this.seen(RequestContext.actor()), { vacancyId: q.vacancyId ?? undefined, stageId: q.stageId ?? undefined, status: q.status ?? undefined }, ...(q.search ?? '').split(/\s+/).filter(Boolean).map((w) => ({ applicant: { OR: [{ firstName: contains(w) }, { lastName: contains(w) }, { email: contains(w) }, { city: contains(w) }] } }))],
    };
    const page = await paginate(q, (p) => this.prisma.jobApplication.findMany({ where, include: LISTED, orderBy: orderBy<Prisma.JobApplicationOrderByWithRelationInput>(q.sort, { name: (d) => ({ applicant: { firstName: d } }), createdAt: (d) => ({ createdAt: d }) }, 'createdAt:desc'), ...p }), () => this.prisma.jobApplication.count({ where }));
    return { ...page, data: page.data.map(this.listed) };
  }

  private listed = (a: Listed) => ({ id: a.id, applicant: { id: a.applicant.id, firstName: a.applicant.firstName, lastName: a.applicant.lastName, email: a.applicant.email, city: a.applicant.city, source: a.applicant.source }, vacancy: { id: a.vacancy.id, number: a.vacancy.number, title: a.vacancy.title }, stage: { id: a.stage.id, name: a.stage.name, kind: a.stage.kind }, status: a.status, createdAt: a.createdAt, updatedAt: a.updatedAt });

  async application(id: string) {
    const actor = RequestContext.actor();
    const a = await this.find(id);
    const pay = actor.permissions.has('recruitment.pay');
    const full = actor.permissions.has('recruitment.view');
    const [events, interviews, assessments, offers, others] = await Promise.all([
      this.prisma.applicationEvent.findMany({ where: { applicationId: id }, orderBy: { createdAt: 'desc' } }),
      this.prisma.interview.findMany({ where: { applicationId: id }, include: { panel: { include: { user: PERSON } } }, orderBy: { at: 'desc' } }),
      this.prisma.assessment.findMany({ where: { applicationId: id }, orderBy: { createdAt: 'desc' } }),
      pay ? this.prisma.jobOffer.findMany({ where: { applicationId: id }, orderBy: { createdAt: 'desc' } }) : [],
      full ? this.prisma.jobApplication.findMany({ where: { AND: [{ applicantId: a.applicantId, id: { not: id } }, this.seen(actor)] }, include: LISTED }) : [],
    ]);
    const offerTrail = offers[0] ? await this.approvals.trail(offers[0].id) : [];
    return {
      ...this.listed(a), phone: a.applicant.phone, summary: a.applicant.summary, closedReason: a.closedReason, employeeId: a.employeeId, vacancyStatus: a.vacancy.status,
      ...(pay && { expectedSalary: numOrNull(a.expectedSalary) }), stages: await this.stages(), others: others.map(this.listed),
      // Interviewers judge for themselves, so they see other people's opinions only after giving their own.
      interviews: interviews.map((i) => {
        const mine = i.panel.find((p) => p.userId === actor.userId);
        const open = !mine || !!mine.givenAt;
        return { id: i.id, title: i.title, at: i.at, minutes: i.minutes, place: i.place, status: i.status, needsMe: !!mine && !mine.givenAt && i.status !== 'CANCELLED', panel: i.panel.map((p) => ({ id: p.userId, name: nameOf(p.user), given: !!p.givenAt, ...(open && p.givenAt && { score: p.score, hire: p.hire, strengths: p.strengths, concerns: p.concerns }) })) };
      }),
      assessments: assessments.map((x) => ({ ...x, score: num(x.score), outOf: num(x.outOf) })),
      events: full ? events : events.filter((e) => e.kind !== 'OFFER' && e.kind !== 'NOTE'),
      ...(pay && { offers: offers.map((o) => ({ id: o.id, salary: num(o.salary), startDate: isoDay(o.startDate), replyBy: isoDay(o.replyBy), terms: o.terms, status: o.status, byName: o.byName, createdAt: o.createdAt })), offerApprovals: offerTrail }),
    };
  }

  private event = (tx: Db, applicationId: string, kind: ApplicationEventKind, text: string, detail: string | null = null, byName = RequestContext.actor().name) => tx.applicationEvent.create({ data: { applicationId, kind, text, detail, byName } });
  private open(a: Listed) {
    if (a.status !== 'ACTIVE') throw conflict('This application is finished.');
  }

  apply(dto: ApplyDto) {
    const { vacancyId, expectedSalary, ...person } = dto;
    return this.prisma.$transaction(async (tx) => {
      const v = await this.findVacancy(vacancyId, tx);
      if (v.status !== 'OPEN') throw conflict('This vacancy isn’t open.', { vacancyId: 'Choose an open vacancy.' });
      const first = await tx.recruitmentStage.findFirstOrThrow({ where: { organisationId: v.organisationId, kind: 'APPLIED' } });
      // Someone who applied before keeps one profile, brought up to date.
      const applicant = await tx.applicant.upsert({ where: { organisationId_email: { organisationId: v.organisationId, email: person.email } }, create: { ...person, organisationId: v.organisationId }, update: Object.fromEntries(Object.entries(person).filter(([, x]) => x !== null && x !== undefined)) });
      if (await tx.jobApplication.count({ where: { vacancyId, applicantId: applicant.id } })) throw conflict('They already applied for this vacancy.', { email: 'Already applied.' });
      const a = await tx.jobApplication.create({ data: { vacancyId, applicantId: applicant.id, stageId: first.id, expectedSalary } });
      await this.event(tx, a.id, 'APPLIED', `Applied for ${v.title}`, applicant.source && `Came from ${applicant.source}`);
      await this.audit.record(tx, { action: 'application.added', targetType: 'application', targetId: a.id, targetLabel: nameOf(applicant), summary: `Added ${nameOf(applicant)} to ${v.title}` });
      return { id: a.id };
    });
  }

  async move(id: string, dto: MoveDto) {
    await this.prisma.$transaction(async (tx) => {
      const a = await this.find(id, tx);
      this.open(a);
      const stage = await tx.recruitmentStage.findFirst({ where: { id: dto.stageId, organisationId: RequestContext.actor().organisationId } });
      if (!stage) throw chooseFromList('stageId', 'step');
      if (stage.kind === 'HIRED') throw conflict('Use “Hire” once they have accepted an offer.');
      if (stage.id === a.stageId) return;
      const { count } = await tx.jobApplication.updateMany({ where: { id, stageId: a.stageId, status: 'ACTIVE' }, data: { stageId: stage.id } });
      if (!count) throw conflict('Someone moved them just now. Look again.');
      await this.event(tx, id, 'MOVED', `Moved from ${a.stage.name} to ${stage.name}`, dto.note);
      await this.audit.record(tx, { action: 'application.moved', targetType: 'application', targetId: id, targetLabel: nameOf(a.applicant), summary: `Moved ${nameOf(a.applicant)} to ${stage.name}` });
    });
  }

  async note(id: string, text: string) {
    await this.find(id);
    await this.event(this.prisma, id, 'NOTE', 'Note', text);
  }

  async contacted(id: string, dto: ContactDto) {
    await this.find(id);
    await this.event(this.prisma, id, 'EMAIL', `Message: ${dto.subject}`, dto.message);
  }

  async close(id: string, dto: CloseApplicationDto) {
    await this.prisma.$transaction(async (tx) => {
      const a = await this.find(id, tx);
      this.open(a);
      const { count } = await tx.jobApplication.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: dto.outcome, closedReason: dto.reason } });
      if (!count) throw conflict('Someone changed this just now. Look again.');
      for (const o of await tx.jobOffer.findMany({ where: { applicationId: id, status: { in: ['WAITING', 'APPROVED', 'SENT', 'ACCEPTED'] } } })) {
        await tx.jobOffer.update({ where: { id: o.id }, data: { status: 'CANCELLED' } });
        await this.approvals.cancel(tx, o.id);
      }
      await tx.interview.updateMany({ where: { applicationId: id, status: 'PLANNED', at: { gt: new Date() } }, data: { status: 'CANCELLED' } });
      const said = dto.outcome === 'REJECTED' ? 'Turned down' : 'Withdrew';
      await this.event(tx, id, 'CLOSED', said, dto.reason);
      await this.audit.record(tx, { action: 'application.closed', targetType: 'application', targetId: id, targetLabel: nameOf(a.applicant), summary: `${nameOf(a.applicant)}: ${said.toLowerCase()}`, changes: this.audit.diff({}, { Reason: dto.reason }) });
    });
  }

  // ---- Interviews and tests

  async plan(id: string, dto: InterviewDto) {
    await this.prisma.$transaction(async (tx) => {
      const a = await this.find(id, tx);
      this.open(a);
      if (new Date(dto.at) < new Date()) throw invalid('That time has already passed.', { at: 'Choose a later time.' });
      const panel = [...new Set(dto.panel)];
      if (!panel.length || (await tx.user.count({ where: { id: { in: panel }, organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' } })) !== panel.length) throw invalid('Choose who will interview them.', { panel: 'Choose people from the list.' });
      const i = await tx.interview.create({ data: { applicationId: id, title: dto.title, at: new Date(dto.at), minutes: dto.minutes, place: dto.place, panel: { create: panel.map((userId) => ({ userId })) } } });
      await this.event(tx, id, 'INTERVIEW', `${dto.title} planned`, dto.place);
      await this.audit.record(tx, { action: 'interview.planned', targetType: 'application', targetId: id, targetLabel: nameOf(a.applicant), summary: `Planned an interview with ${nameOf(a.applicant)}` });
      await this.notifications.notify(tx, panel, { category: 'recruitment', title: `Interview with ${nameOf(a.applicant)}`, body: `${dto.title} for ${a.vacancy.title}, ${dto.place}`, link: `/recruitment/applicants/${id}`, dedupeKey: `${i.id}:planned` });
    });
  }

  async cancelInterview(interviewId: string) {
    await this.prisma.$transaction(async (tx) => {
      const i = await tx.interview.findUnique({ where: { id: interviewId }, include: { panel: true } });
      if (!i) throw notFound('interview');
      const a = await this.find(i.applicationId, tx);
      const { count } = await tx.interview.updateMany({ where: { id: interviewId, status: 'PLANNED' }, data: { status: 'CANCELLED' } });
      if (!count) throw conflict('This interview is already finished.');
      await this.event(tx, a.id, 'INTERVIEW', `${i.title} cancelled`);
      await this.notifications.notify(tx, i.panel.map((p) => p.userId), { category: 'recruitment', title: `Interview with ${nameOf(a.applicant)} is cancelled`, body: i.title, link: `/recruitment/applicants/${a.id}`, dedupeKey: `${i.id}:cancelled` });
    });
  }

  /** Each interviewer answers once, for themselves. */
  async feedback(interviewId: string, dto: FeedbackDto) {
    const actor = RequestContext.actor();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.interviewer.updateMany({ where: { interviewId, userId: actor.userId, givenAt: null, interview: { status: { not: 'CANCELLED' }, application: { vacancy: { organisationId: actor.organisationId } } } }, data: { ...dto, givenAt: new Date() } });
      if (!count) throw conflict('You aren’t on this interview, or you already answered.');
      const i = await tx.interview.findUniqueOrThrow({ where: { id: interviewId }, include: { panel: true } });
      if (i.panel.every((p) => p.givenAt)) await tx.interview.update({ where: { id: interviewId }, data: { status: 'DONE' } });
      await this.event(tx, i.applicationId, 'INTERVIEW', `Gave feedback on ${i.title}`);
    });
  }

  async assess(id: string, dto: AssessmentDto) {
    if (dto.score > dto.outOf) throw invalid('The score is more than the total.', { score: `Must be ${dto.outOf} or less.` });
    const a = await this.find(id);
    this.open(a);
    await this.prisma.$transaction(async (tx) => {
      await tx.assessment.create({ data: { ...dto, applicationId: id, byName: RequestContext.actor().name } });
      await this.event(tx, id, 'ASSESSMENT', `${dto.name}: ${dto.score} of ${dto.outOf}`, dto.note);
    });
  }

  // ---- Offers and hiring

  offer(id: string, dto: OfferDto) {
    const actor = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM job_applications WHERE id = ${id}::uuid FOR UPDATE`;
      const a = await this.find(id, tx);
      this.open(a);
      if (await tx.jobOffer.count({ where: { applicationId: id, status: { in: ['WAITING', 'APPROVED', 'SENT', 'ACCEPTED'] } } })) throw conflict('They already have an offer. Cancel it before making another.');
      const o = await tx.jobOffer.create({ data: { applicationId: id, salary: dto.salary, startDate: toDay(dto.startDate), replyBy: toDay(dto.replyBy), terms: dto.terms, byName: actor.name } });
      const stage = await tx.recruitmentStage.findFirstOrThrow({ where: { organisationId: actor.organisationId, kind: 'OFFER' } });
      await tx.jobApplication.update({ where: { id }, data: { stageId: stage.id } });
      await this.event(tx, id, 'OFFER', 'Offer sent for approval');
      await this.approvals.start(tx, { kind: 'OFFER', subjectId: o.id, title: `Offer to ${nameOf(a.applicant)}`, detail: a.vacancy.title, amount: dto.salary, link: `/recruitment/applicants/${id}`, departmentId: a.vacancy.departmentId });
      await this.audit.record(tx, { action: 'offer.made', targetType: 'application', targetId: id, targetLabel: nameOf(a.applicant), summary: `Asked for approval to offer ${nameOf(a.applicant)} a job` });
      return { id: o.id };
    });
  }

  private async findOffer(id: string, db: Db = this.prisma) {
    const o = await db.jobOffer.findUnique({ where: { id } });
    if (!o) throw notFound('offer');
    return { offer: o, application: await this.find(o.applicationId, db) };
  }

  async setOffer(id: string, dto: OfferStatusDto) {
    const from = { SENT: ['APPROVED'], ACCEPTED: ['SENT'], DECLINED: ['SENT'], CANCELLED: ['WAITING', 'APPROVED', 'SENT'] } as const;
    await this.prisma.$transaction(async (tx) => {
      const { application: a } = await this.findOffer(id, tx);
      const { count } = await tx.jobOffer.updateMany({ where: { id, status: { in: [...from[dto.to]] } }, data: { status: dto.to, ...(dto.to === 'SENT' && { sentAt: new Date() }) } });
      if (!count) throw conflict(dto.to === 'SENT' ? 'The offer has to be approved first.' : 'That isn’t possible right now.');
      if (dto.to === 'CANCELLED') await this.approvals.cancel(tx, id);
      await this.event(tx, a.id, 'OFFER', { SENT: 'Offer letter sent', ACCEPTED: 'Accepted the offer', DECLINED: 'Declined the offer', CANCELLED: 'Offer cancelled' }[dto.to]);
      await this.audit.record(tx, { action: `offer.${dto.to.toLowerCase()}`, targetType: 'application', targetId: a.id, targetLabel: nameOf(a.applicant), summary: `Offer to ${nameOf(a.applicant)}: ${dto.to.toLowerCase()}` });
    });
  }

  /** The words of the letter, to copy or print. Nothing is sent from here. */
  async letter(id: string) {
    const { offer: o, application: a } = await this.findOffer(id);
    if (!['APPROVED', 'SENT', 'ACCEPTED'].includes(o.status)) throw conflict('The offer has to be approved first.');
    const v = await this.prisma.vacancy.findUniqueOrThrow({ where: { id: a.vacancyId }, include: { ...VACANCY, organisation: true } });
    const long = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const contract = { FULL_TIME: 'full-time', PART_TIME: 'part-time', CONTRACT: 'contract', INTERN: 'internship' } as Record<string, string>;
    const text = [
      long(new Date()), nameOf(a.applicant), `Dear ${a.applicant.firstName},`, `We are pleased to offer you the ${contract[v.employmentType] ?? ''} position of ${v.title} in our ${v.department.name} department at ${v.branch.name}.`.replace('  ', ' '),
      `Your basic salary will be ${naira(o.salary)} a month before tax and other deductions. Your first day will be ${long(o.startDate)}.`, ...(o.terms ? [o.terms] : []), `Please let us know by ${long(o.replyBy)} whether you accept.`, 'We look forward to working with you.', `Yours sincerely,\n${o.byName}\n${v.organisation.legalName ?? v.organisation.name}`,
    ].join('\n\n');
    return { title: `Offer letter for ${nameOf(a.applicant)}`, organisation: v.organisation.name, address: v.organisation.address, text };
  }

  /** Turns an applicant into an employee. Everything already known is carried over, so nothing is typed twice. */
  async hire(id: string, dto: HireDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM job_applications WHERE id = ${id}::uuid FOR UPDATE`;
        const a = await this.find(id, tx);
        this.open(a);
        if (!(await tx.jobOffer.count({ where: { applicationId: id, status: 'ACCEPTED' } }))) throw conflict('They have to accept an offer first.');
        await tx.$queryRaw`SELECT 1 FROM vacancies WHERE id = ${a.vacancyId}::uuid FOR UPDATE`;
        const v = await tx.vacancy.findUniqueOrThrow({ where: { id: a.vacancyId } });
        const hired = await tx.jobApplication.count({ where: { vacancyId: v.id, status: 'HIRED' } });
        if (hired >= v.openings) throw conflict('Everyone needed for this vacancy has been hired.');
        const e = await this.employees.createIn(tx, { firstName: a.applicant.firstName, lastName: a.applicant.lastName, employmentType: v.employmentType, startDate: dto.startDate, branchId: v.branchId, departmentId: v.departmentId, positionId: v.positionId, managerId: dto.managerId, shiftId: dto.shiftId });
        await tx.employee.update({ where: { id: e.id }, data: { personalEmail: a.applicant.email, personalPhone: a.applicant.phone } });
        const stage = await tx.recruitmentStage.findFirstOrThrow({ where: { organisationId: v.organisationId, kind: 'HIRED' } });
        await tx.jobApplication.update({ where: { id }, data: { status: 'HIRED', stageId: stage.id, employeeId: e.id } });
        if (hired + 1 === v.openings) await tx.vacancy.update({ where: { id: v.id }, data: { status: 'CLOSED' } });
        await this.event(tx, id, 'HIRED', `Hired as ${e.staffNumber}`);
        await this.audit.record(tx, { action: 'application.hired', targetType: 'application', targetId: id, targetLabel: nameOf(a.applicant), summary: `Hired ${nameOf(a.applicant)} as ${v.title}` });
        return { employeeId: e.id, staffNumber: e.staffNumber };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('They were already hired.');
      throw e;
    }
  }

  /** Interviews that need this person, soonest first. */
  async myInterviews() {
    const { userId } = RequestContext.actor();
    const rows = await this.prisma.interview.findMany({ where: { status: 'PLANNED', panel: { some: { userId, givenAt: null } } }, include: { application: { include: LISTED } }, orderBy: { at: 'asc' }, take: 20 });
    return rows.map((i) => ({ id: i.id, title: i.title, at: i.at, place: i.place, applicationId: i.applicationId, applicant: nameOf(i.application.applicant), vacancy: i.application.vacancy.title }));
  }

  /** Where people are, and how many got through each step. */
  async overview() {
    const actor = RequestContext.actor();
    const vacancy = within(actor, 'recruitment.view', COLUMNS) as Prisma.VacancyWhereInput;
    const [stages, now, open, outcomes, sources] = await Promise.all([
      this.stages(), this.prisma.jobApplication.groupBy({ by: ['stageId'], where: { vacancy, status: { in: ['ACTIVE', 'HIRED'] } }, _count: true }), this.prisma.vacancy.aggregate({ where: { AND: [vacancy, { status: 'OPEN' }] }, _count: true, _sum: { openings: true } }),
      this.prisma.jobApplication.groupBy({ by: ['status'], where: { vacancy }, _count: true }), this.prisma.applicant.groupBy({ by: ['source'], where: { applications: { some: { vacancy } } }, _count: true, orderBy: { _count: { source: 'desc' } }, take: 6 }),
    ]);
    const of = (s: string) => outcomes.find((o) => o.status === s)?._count ?? 0;
    return { openVacancies: open._count, peopleNeeded: open._sum.openings ?? 0, active: of('ACTIVE'), hired: of('HIRED'), rejected: of('REJECTED'), withdrawn: of('WITHDRAWN'), stages: stages.map((s) => ({ ...s, count: now.find((n) => n.stageId === s.id)?._count ?? 0 })), sources: sources.map((s) => ({ name: s.source ?? 'Not given', count: s._count })) };
  }
}
