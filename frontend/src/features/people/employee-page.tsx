import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Link2, Lock, Pencil } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Badge, Panel, Skeleton, Tab, TabList, TabPanel, Tabs } from '@kore/ui/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@kore/ui/components/ui/menu';
import { api } from '@kore/ui/services/api';
import { ago, day, fullName } from '@kore/ui/utils/format';
import { Activity } from '@/features/audit-log/activity';
import { EmployeeDoors } from '@/features/doors/rules';
import { LeaveBalances } from '@/features/leave/balances';
import { EmployeeAppraisals } from '@/features/appraisals/employee-appraisals';
import { SalaryDetails } from '@/features/payroll/salaries';
import { EmployeeAssets } from '@/features/assets/assets';
import { EmployeeDocuments } from '@/features/documents/pages';
import { EmployeeCard } from '@/features/cards/employee-card';
import { EmployeeIdCard } from '@/features/id-cards/id-card-panel';
import { LinkDialog } from '@/components/shared/link-dialog';
import { useCan, useCanFor, useMe } from '@/hooks/use-session';
import { ConductAndBenefits } from './conduct';
import { EmployeeForm, PrivateForm, STATUS_ACTIONS, StatusForm } from './forms';
import { PassportPhoto } from './photo';
import { type EmployeeRecord, EMPLOYEE_STATUS, type EmployeeStatus, EMPLOYMENT_TYPES, type PrivateDetails, type StatusChange } from './types';

function Private({ e, onSaved }: { e: EmployeeRecord; onSaved: () => void }) {
  const can = useCan();
  const [editing, setEditing] = useState(false);
  const { data: d, isPending, error, refetch } = useQuery({ queryKey: ['employees', e.id, 'private'], queryFn: () => api.get<PrivateDetails>(`/employees/${e.id}/private`) });
  return (
    <Panel title={<span className="flex items-center gap-2"><Lock className="size-4 text-muted" /> Private details</span>} action={d && can('employees.update') && e.status !== 'LEFT' && <Button size="sm" icon={<Pencil />} onClick={() => setEditing(true)}>Edit</Button>}>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : isPending ? <Skeleton className="h-28" /> : (
        <DetailList className="xl:grid-cols-2" items={[['Personal phone', d.personalPhone], ['Personal email', d.personalEmail], ['Date of birth', day(d.dateOfBirth)], ['Home address', d.address], ['Next of kin', d.nextOfKinName && [d.nextOfKinName, d.nextOfKinRelation && `(${d.nextOfKinRelation})`].filter(Boolean).join(' ')], ['Next of kin’s phone', d.nextOfKinPhone]]} />
      )}
      {d && <PrivateForm key={String(editing)} id={e.id} details={d} open={editing} onClose={() => setEditing(false)} onSaved={onSaved} />}
    </Panel>
  );
}

function History({ id }: { id: string }) {
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['employees', id, 'history'], queryFn: () => api.get<StatusChange[]>(`/employees/${id}/history`) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isPending) return <Skeleton className="m-4 h-24" />;
  return (
    <ol className="divide-y divide-line">
      {data.map((h) => (
        <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3">
          <div>
            <p><Badge tone={EMPLOYEE_STATUS[h.to].tone}>{EMPLOYEE_STATUS[h.to].label}</Badge> <span className="ml-1">from {day(h.effectiveOn)}</span></p>
            {h.reason && <p className="mt-1 text-ink-soft">{h.reason}</p>}
          </div>
          <span className="text-[13px] text-muted">{h.byName}, {ago(h.createdAt)}</span>
        </li>
      ))}
    </ol>
  );
}

export function EmployeePage() {
  const { id = '' } = useParams();
  const me = useMe();
  const can = useCan();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [to, setTo] = useState<EmployeeStatus | null>(null);
  const [params, setParams] = useSearchParams();
  const linking = params.get('link') === '1';
  const setLinking = (on: boolean) => setParams(on ? { link: '1' } : {}, { replace: true });
  const { data: e, isPending, error, refetch } = useQuery({ queryKey: ['employees', id], queryFn: () => api.get<EmployeeRecord>(`/employees/${id}`) });
  const sees = useCanFor(e);
  if (isPending) return <div className="space-y-4 p-8"><Skeleton className="h-8 w-64" /><Skeleton className="h-60 rounded-lg" /></div>;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const own = e.user?.id === me.id;
  // Managers always see their own team's leave and appraisals, whatever their role says.
  const theirs = !!me.employee && e.manager?.id === me.employee.id;
  const refresh = () => {
    for (const key of ['employees', 'cards', 'id-cards', 'attendance', 'audit-logs']) void client.invalidateQueries({ queryKey: [key] });
  };
  const changes = can('employees.status') && !own ? e.nextStatuses : [];
  return (
    <Page
      title={fullName(e)} description={[e.staffNumber, e.position?.title, e.department.name].filter(Boolean).join(' · ')} meta={<Badge tone={EMPLOYEE_STATUS[e.status].tone}>{EMPLOYEE_STATUS[e.status].label}</Badge>}
      actions={
        <>
          {sees('attendance.view') && <Link to={`/attendance/people/${e.id}`} className={buttonStyles()}>Attendance</Link>}
          {sees('employees.update') && e.status !== 'LEFT' && !e.profileDoneAt && <Button icon={<Link2 />} onClick={() => setLinking(true)}>Profile link</Button>}
          {sees('employees.update') && e.status !== 'LEFT' && <Button icon={<Pencil />} onClick={() => setEditing(true)}>Edit</Button>}
          {changes.length > 0 && (
            <Menu>
              <MenuTrigger asChild><Button variant={e.status === 'ONBOARDING' ? 'primary' : 'secondary'}>Change status <ChevronDown /></Button></MenuTrigger>
              <MenuContent>{changes.map((s) => <MenuItem key={s} danger={STATUS_ACTIONS[s].danger} onSelect={() => setTo(s)}>{STATUS_ACTIONS[s].label}</MenuItem>)}</MenuContent>
            </Menu>
          )}
        </>
      }
    >
      {e.status === 'ONBOARDING' && <p className="mb-5 rounded-md bg-info-wash px-4 py-3 text-info">{e.firstName} starts on {day(e.startDate)}. Mark them as working when they arrive.</p>}
      {e.status === 'LEFT' && <p className="mb-5 rounded-md bg-ink/6 px-4 py-3 text-ink-soft">{e.firstName} left on {day(e.endDate)}. This record is kept for reference.</p>}
      {sees('employees.update') && e.status !== 'LEFT' && !e.profileDoneAt && e.profileLinks[0] && <p className="mb-5 rounded-md bg-warning-wash px-4 py-3 text-warning">{Date.parse(e.profileLinks[0].expiresAt) > Date.now() ? `${e.firstName} hasn’t completed their profile yet. Their link works until ${day(e.profileLinks[0].expiresAt)}.` : `${e.firstName}’s profile link expired before they used it. Get a new one to send them.`}</p>}
      <Tabs value={params.get('tab') ?? 'overview'} onValueChange={(tab) => setParams(tab === 'overview' ? {} : { tab }, { replace: true })}>
        <TabList><Tab value="overview">Overview</Tab>{(theirs || sees('leave.view')) && <Tab value="leave">Leave</Tab>}{sees('conduct.view') && <Tab value="conduct">Conduct and benefits</Tab>}{(theirs || sees('reviews.view')) && <Tab value="appraisals">Appraisals</Tab>}{can('documents.view') && <Tab value="documents">Documents</Tab>}{sees('assets.view') && <Tab value="assets">Assets</Tab>}{can('payroll.view') && <Tab value="pay">Pay</Tab>}<Tab value="history">Employment history</Tab>{can('audit.view') && <Tab value="activity">Changes</Tab>}</TabList>
        <TabPanel value="overview" className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
          <div className="space-y-5">
            <Panel title="Work">
              <DetailList items={[['Staff number', e.staffNumber], ['Branch', e.branch.name], ['Department', e.department.name], ['Job position', e.position?.title], ['Manager', e.manager && <Link className="text-brand hover:underline" to={`/people/${e.manager.id}`}>{fullName(e.manager)}</Link>], ['Shift', e.shift?.name ?? 'No fixed hours'], ['Employment', EMPLOYMENT_TYPES[e.employmentType]], ['Start date', day(e.startDate)], ['Work email', e.workEmail], ['Work phone', e.workPhone], ['Sign-in account', e.user ? (can('users.view') ? <Link className="text-brand hover:underline" to={`/settings/users/${e.user.id}`}>{e.user.email}</Link> : e.user.email) : 'None']]} />
            </Panel>
            {sees('cards.view') && <EmployeeIdCard employee={e} />}
            {sees('employees.view_private') && <Private e={e} onSaved={refresh} />}
          </div>
          <div className="space-y-5"><PassportPhoto employee={e} />{sees('cards.view') && <EmployeeCard employee={e} />}{can('doors.view') && <EmployeeDoors id={e.id} name={e.firstName} />}</div>
        </TabPanel>
        <TabPanel value="leave"><LeaveBalances employeeId={e.id} name={fullName(e)} own={own} working={e.status !== 'LEFT'} /></TabPanel>
        <TabPanel value="conduct"><ConductAndBenefits id={e.id} name={e.firstName} own={own} /></TabPanel>
        <TabPanel value="appraisals"><EmployeeAppraisals id={e.id} name={e.firstName} /></TabPanel>
        <TabPanel value="documents"><EmployeeDocuments id={e.id} name={e.firstName} /></TabPanel>
        <TabPanel value="assets"><EmployeeAssets id={e.id} name={e.firstName} /></TabPanel>
        <TabPanel value="pay"><Panel title="Salary"><SalaryDetails id={e.id} own={own} /></Panel></TabPanel>
        <TabPanel value="history"><Panel title="Employment history" flush><History id={e.id} /></Panel></TabPanel>
        <TabPanel value="activity"><Panel title="Changes to this record" flush><Activity targetId={e.id} /></Panel></TabPanel>
      </Tabs>
      {sees('employees.update') && <LinkDialog open={linking} onClose={() => { setLinking(false); refresh(); }} title={`Profile link for ${fullName(e)}`} body={`Copy this and send it to ${e.firstName}, for example on WhatsApp. They fill in their contact details, next of kin and passport photo themselves. No account is needed.`} source={`employees/${e.id}/profile-link`} />}
      <EmployeeForm key={`edit-${editing}`} employee={e} open={editing} onClose={() => setEditing(false)} onSaved={refresh} />
      {to && <StatusForm key={to} employee={e} to={to} open onClose={() => setTo(null)} onSaved={refresh} />}
    </Page>
  );
}
