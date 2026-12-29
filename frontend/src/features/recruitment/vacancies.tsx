import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ListOrdered, Pencil, Plus } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList, FigureStrip } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { cn } from '@kore/ui/lib/cn';
import { api } from '@kore/ui/services/api';
import { ago, day, money, plural } from '@kore/ui/utils/format';
import { ApprovalTrail } from '@/components/shared/approval-trail';
import { None, TitleCell } from '@/components/shared/cells';
import { RecordView } from '@/components/shared/record-view';
import { EMPLOYMENT_TYPES } from '@/features/people/types';
import { useOpenNew } from '@/hooks/use-open-new';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { labels } from '@/lib/values';
import type { Page as PageOf } from '@/types/api';
import { ApplicantForm, StagesForm, VacancyForm } from './forms';
import { type Application, APPLICATION_STATUS, type Stage, type Vacancy, VACANCY_STATUS, type VacancyRecord } from './types';

const VACANCIES: Column<Vacancy>[] = [
  { id: 'title', header: 'Vacancy', sort: 'title', cell: (v) => <TitleCell to={`/recruitment/vacancies/${v.id}`} title={v.title} detail={v.number} /> },
  { id: 'department', header: 'Department', cell: (v) => v.department.name },
  { id: 'branch', header: 'Branch', cell: (v) => v.branch.name },
  { id: 'applicants', header: 'Applicants', align: 'right', cell: (v) => String(v.applicants) },
  { id: 'hired', header: 'Hired', align: 'right', cell: (v) => `${v.hired} of ${v.openings}` },
  { id: 'closes', header: 'Closes', sort: 'closesOn', cell: (v) => (v.closesOn ? day(v.closesOn) : <None>No date</None>) },
  { id: 'status', header: 'Status', cell: (v) => <Badge tone={VACANCY_STATUS[v.status].tone}>{VACANCY_STATUS[v.status].label}</Badge> },
];
interface Overview { openVacancies: number; peopleNeeded: number; active: number; hired: number }

export function VacanciesPage() {
  const go = useNavigate();
  const openNew = useOpenNew();
  const can = useCan();
  const list = useListState('number:desc');
  const [steps, setSteps] = useState(false);
  const params = { status: list.values.status, search: list.search, sort: list.sort, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['vacancies', params], queryFn: () => api.get<PageOf<Vacancy>>('/vacancies', params), placeholderData: keepPreviousData });
  const o = useQuery({ queryKey: ['recruitment', 'overview'], queryFn: () => api.get<Overview>('/recruitment/overview') }).data;
  const stages = useQuery({ queryKey: ['recruitment', 'stages'], queryFn: () => api.get<Stage[]>('/recruitment/stages') }).data;
  const manage = can('recruitment.manage');
  const add = manage && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Add vacancy</Button>;
  return (
    <Page title="Vacancies" description="Jobs to fill. Each one is approved before people can be added to it." actions={<>{manage && stages && <Button icon={<ListOrdered />} onClick={() => setSteps(true)}>Hiring steps</Button>}{add}</>}>
      <div className="space-y-5">
        <FigureStrip items={[{ label: 'Open vacancies', value: o?.openVacancies }, { label: 'People still needed', value: o?.peopleNeeded }, { label: 'Applicants in progress', value: o?.active }, { label: 'Hired', value: o?.hired }]} />
        <DataTable
          name="vacancies" columns={VACANCIES} query={query} list={list} noun={['vacancy', 'vacancies']} searchPlaceholder="Search title or number" filterKeys={['status']} onRowClick={(v) => void go(`/recruitment/vacancies/${v.id}`)}
          filters={<FilterSelect label="Status" value={list.values.status} onChange={(status) => list.set({ status })} options={labels(VACANCY_STATUS)} />}
          empty={{ title: 'No vacancies yet', body: 'Add one when a department needs someone.', action: add }}
        />
      </div>
      <VacancyForm key={`new-${list.values.new}`} record={null} open={list.values.new === '1' && manage} onClose={() => list.set({ new: null })} onAdded={(id) => openNew(`/recruitment/vacancies/${id}`)} />
      {steps && stages && <StagesForm stages={stages} open onClose={() => setSteps(false)} />}
    </Page>
  );
}

const APPLICANTS = (withVacancy: boolean): Column<Application>[] => [
  { id: 'name', header: 'Name', sort: 'name', cell: (a) => <TitleCell to={`/recruitment/applicants/${a.id}`} title={`${a.applicant.firstName} ${a.applicant.lastName}`} detail={a.applicant.email} /> },
  ...(withVacancy ? [{ id: 'vacancy', header: 'Vacancy', cell: (a: Application) => <span>{a.vacancy.title}<span className="block text-[13px] text-muted">{a.vacancy.number}</span></span> }] : []),
  { id: 'city', header: 'City', cell: (a) => a.applicant.city ?? <None>Not given</None> },
  { id: 'source', header: 'Came from', cell: (a) => a.applicant.source ?? <None>Not known</None> },
  { id: 'stage', header: 'Step', cell: (a) => a.stage.name },
  { id: 'applied', header: 'Applied', sort: 'createdAt', cell: (a) => ago(a.createdAt) },
  { id: 'status', header: 'Status', cell: (a) => <Badge tone={APPLICATION_STATUS[a.status].tone}>{APPLICATION_STATUS[a.status].label}</Badge> },
];

function Applicants({ vacancy, stages, name }: { vacancy?: VacancyRecord; stages: (Stage & { count?: number })[]; name: string }) {
  const go = useNavigate();
  const openNew = useOpenNew();
  const can = useCan();
  const list = useListState('createdAt:desc');
  const params = { vacancyId: vacancy?.id, stageId: list.values.stage, status: list.values.status, search: list.search, sort: list.sort, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['applications', params], queryFn: () => api.get<PageOf<Application>>('/applications', params), placeholderData: keepPreviousData });
  const canAdd = can('recruitment.manage') && (!vacancy || vacancy.status === 'OPEN');
  return (
    <>
      <DataTable
        name={name} columns={APPLICANTS(!vacancy)} query={query} list={list} noun={['applicant', 'applicants']} searchPlaceholder="Search name, email or city" filterKeys={['stage', 'status']} onRowClick={(a) => void go(`/recruitment/applicants/${a.id}`)}
        filters={<><FilterSelect label="Step" value={list.values.stage} onChange={(stage) => list.set({ stage })} options={stages.map((s) => ({ value: s.id, label: s.name }))} /><FilterSelect label="Status" value={list.values.status} onChange={(status) => list.set({ status })} options={labels(APPLICATION_STATUS)} /></>}
        empty={{ title: 'No applicants yet', body: vacancy && vacancy.status !== 'OPEN' ? 'People can be added once the vacancy is approved and open.' : 'Add people as their applications come in.' }}
      />
      {canAdd && <ApplicantForm key={`add-${list.values.add}`} open={list.values.add === '1'} onClose={() => list.set({ add: null })} vacancy={vacancy && { id: vacancy.id, name: vacancy.title }} onAdded={(id) => openNew(`/recruitment/applicants/${id}`)} />}
    </>
  );
}

export function ApplicantsPage() {
  const can = useCan();
  const list = useListState('');
  const stages = useQuery({ queryKey: ['recruitment', 'stages'], queryFn: () => api.get<Stage[]>('/recruitment/stages') }).data ?? [];
  return (
    <Page title="Applicants" description="Everyone who applied, for every vacancy." actions={can('recruitment.manage') && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ add: '1' })}>Add applicant</Button>}>
      <Applicants stages={stages} name="applicants" />
    </Page>
  );
}

const MOVES = { ON_HOLD: { title: 'Put this vacancy on hold?', body: 'Nobody new can be added until you open it again.', label: 'Put on hold' }, CLOSED: { title: 'Close this vacancy?', body: 'People already in progress stay where they are.', label: 'Close vacancy' }, OPEN: { title: 'Open this vacancy again?', body: 'People can be added to it again.', label: 'Open again' } };

export function VacancyPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const refresh = useRefresh();
  const list = useListState('');
  const [editing, setEditing] = useState(false);
  const [to, setTo] = useState<keyof typeof MOVES | null>(null);
  const [sending, setSending] = useState(false);
  const query = useQuery({ queryKey: ['vacancies', id], queryFn: () => api.get<VacancyRecord>(`/vacancies/${id}`) });
  const manage = can('recruitment.manage');
  const send = async () => {
    setSending(true);
    try {
      await api.post(`/vacancies/${id}/submit`);
      toast.success('Sent for approval');
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setSending(false);
  };
  return (
    <RecordView query={query}>
      {(v) => (
        <Page
          title={v.title} description={`${v.number}, ${v.department.name}, ${v.branch.name}`} meta={<Badge tone={VACANCY_STATUS[v.status].tone}>{VACANCY_STATUS[v.status].label}</Badge>}
          actions={manage && (
            <>
              {v.status !== 'CLOSED' && v.status !== 'WAITING' && <Button icon={<Pencil />} onClick={() => setEditing(true)}>Edit</Button>}
              {v.status === 'OPEN' && <Button onClick={() => setTo('ON_HOLD')}>Put on hold</Button>}
              {['OPEN', 'ON_HOLD', 'DRAFT'].includes(v.status) && <Button onClick={() => setTo('CLOSED')}>Close</Button>}
              {(v.status === 'ON_HOLD' || (v.status === 'CLOSED' && v.openedAt)) && <Button onClick={() => setTo('OPEN')}>Open again</Button>}
              {v.status === 'DRAFT' && <Button variant="primary" loading={sending} onClick={() => void send()}>Send for approval</Button>}
              {v.status === 'OPEN' && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ add: '1' })}>Add applicant</Button>}
            </>
          )}
        >
          <div className="space-y-5">
            <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
              <Panel title="About the job">
                <DetailList items={[['People needed', `${v.openings}, ${v.hired} hired`], ['Employment', EMPLOYMENT_TYPES[v.employmentType as keyof typeof EMPLOYMENT_TYPES]], ['Job position', v.position?.title], ['Applications close', day(v.closesOn)], ['Added by', v.createdBy], ...(v.salaryFrom || v.salaryTo ? [['Monthly pay', [v.salaryFrom, v.salaryTo].filter(Boolean).map((n) => money(n!)).join(' to ')] as [string, string]] : [])]} />
                <h3 className="mt-5 mb-1 font-medium">What the job involves</h3>
                <p className="max-w-prose whitespace-pre-line text-ink-soft">{v.description}</p>
                {v.requirements && <><h3 className="mt-4 mb-1 font-medium">What the person needs</h3><p className="max-w-prose whitespace-pre-line text-ink-soft">{v.requirements}</p></>}
              </Panel>
              <ApprovalTrail approvals={v.approvals} />
            </div>
            {v.openedAt && (
              <>
                <div className="flex overflow-x-auto rounded-lg border border-line bg-surface" role="group" aria-label="Applicants at each step">
                  {v.stages.map((s) => (
                    <button key={s.id} type="button" aria-pressed={list.values.stage === s.id} onClick={() => list.set({ stage: list.values.stage === s.id ? null : s.id })} className={cn('min-w-28 flex-1 border-l border-line px-4 py-3 text-left first:border-l-0 hover:bg-sunken aria-pressed:bg-brand-wash')}>
                      <span className="block text-[13px] text-muted">{s.name}</span>
                      <span className="block text-xl font-semibold tabular-nums">{s.count}</span>
                    </button>
                  ))}
                </div>
                <Applicants vacancy={v} stages={v.stages} name="vacancy-applicants" />
              </>
            )}
          </div>
          {editing && <VacancyForm record={v} open onClose={() => setEditing(false)} />}
          {to && <ConfirmDialog open onOpenChange={() => setTo(null)} title={MOVES[to].title} body={to === 'CLOSED' && v.hired < v.openings ? `${plural(v.openings - v.hired, 'person', 'people')} still needed. ${MOVES[to].body}` : MOVES[to].body} confirmLabel={MOVES[to].label} success="Vacancy updated" onConfirm={() => api.post(`/vacancies/${id}/status`, { to }).then(refresh)} />}
        </Page>
      )}
    </RecordView>
  );
}
