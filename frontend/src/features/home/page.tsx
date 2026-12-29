import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { FigureStrip } from '@kore/ui/components/data-display/details';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Badge, Panel, Skeleton } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { ago, day, money, shortMoney } from '@kore/ui/utils/format';
import { Chart } from '@/components/charts/charts';
import { type Approval } from '@/components/shared/approval-trail';
import type { Post } from '@/features/news/pages';
import { NotificationItem } from '@/features/notifications/item';
import { useNotifications } from '@/features/notifications/use-notifications';
import { Meter } from '@/features/spending/expenses';
import { useCan, useMe } from '@/hooks/use-session';
import { today } from '@/lib/values';
import { PAYROLL_STATUS } from '@/lib/words';
import type { Page as PageOf } from '@/types/api';

/** Parts are null when this person may not see that subject for more than themselves. */
interface Home {
  people: { total: number; active: number; away: number; byDepartment: { name: string; value: number }[] } | null;
  attendance: { today: { here: number; late: number; absent: number } | null; days: { day: string; present: number; late: number; absent: number }[] } | null;
  recruitment: { open: number; stages: { name: string; value: number }[] } | null;
  spending: { spent: number; waiting: number; months: { name: string; value: number }[] } | null;
  budgets: { name: string; budget: number; used: number }[] | null;
  payroll: { id: string; year: number; month: number; status: string; net: number } | null;
  purchasesWaiting: number | null;
  events: { id: string; title: string; kind: string; startsAt: string; place: string | null }[];
  tasks: { open: number; late: number };
}

const More = ({ to, children = 'See all' }: { to: string; children?: ReactNode }) => <Link to={to} className="inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap text-brand hover:underline">{children} <ArrowRight className="size-3.5" /></Link>;

function ThingsToFinish() {
  const can = useCan();
  const me = useMe();
  const headless = useQuery({ queryKey: ['departments', 'without-head'], queryFn: () => api.get<PageOf<{ id: string }>>('/departments', { status: 'ACTIVE', withoutHead: true, pageSize: 1 }), enabled: can('departments.manage') }).data?.meta.total ?? 0;
  const invited = useQuery({ queryKey: ['users', 'invited'], queryFn: () => api.get<PageOf<{ id: string }>>('/users', { status: 'INVITED', pageSize: 1 }), enabled: can('users.create') }).data?.meta.total ?? 0;
  const items: { text: string; to: string }[] = [];
  if (!me.mfaEnabled) items.push({ text: 'Turn on two-step sign-in to protect your account', to: '/account' });
  if (headless) items.push({ text: `${headless} ${headless === 1 ? 'department has' : 'departments have'} no head, so nobody gets their approval requests`, to: '/organisation/departments?withoutHead=true&status=ACTIVE' });
  if (invited) items.push({ text: `${invited} ${invited === 1 ? 'person hasn’t' : 'people haven’t'} set up their account yet`, to: '/settings/users?status=INVITED' });
  if (!items.length) return null;
  return <Panel title="Things to finish" flush><ul className="divide-y divide-line">{items.map((x) => <li key={x.to}><Link to={x.to} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-sunken">{x.text}<ArrowRight className="size-4 shrink-0 text-muted" /></Link></li>)}</ul></Panel>;
}

export function HomePage() {
  const me = useMe();
  const hour = new Date().getHours();
  const now = today();
  // Six months, starting on the first of one, so no month is cut in half.
  const from = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 6, 1)).toISOString().slice(0, 10);
  const home = useQuery({ queryKey: ['home', now], queryFn: () => api.get<Home>('/home', { from, to: now }), refetchInterval: 120_000 });
  const waiting = useQuery({ queryKey: ['approvals', 'home'], queryFn: () => api.get<PageOf<Approval>>('/approvals', { mine: true, pageSize: 5 }) }).data;
  const news = useQuery({ queryKey: ['news', 'home'], queryFn: () => api.get<PageOf<Post>>('/news', { pageSize: 4 }) }).data?.data;
  const interviews = useQuery({ queryKey: ['recruitment', 'my-interviews'], queryFn: () => api.get<{ id: string; title: string; at: string; place: string | null; applicationId: string; applicant: string; vacancy: string }[]>('/recruitment/my-interviews') }).data;
  const notes = useNotifications(1, 5);
  const h = home.data;
  const figures = [
    { label: 'Need your answer', value: waiting?.meta.total, to: '/approvals' },
    { label: 'Your tasks', value: h?.tasks.open, note: h && (h.tasks.late ? <span className="text-danger">{h.tasks.late} late</span> : 'None late'), to: '/tasks' },
    ...(h?.people ? [{ label: 'Employees', value: h.people.total, note: h.people.away ? `${h.people.away} on leave today` : 'Nobody on leave today', to: '/people' }] : []),
    ...(h?.attendance?.today ? [{ label: 'At work today', value: h.attendance.today.here, note: `${h.attendance.today.late} late, ${h.attendance.today.absent} absent`, to: '/attendance' }] : []),
    ...(h?.spending ? [{ label: 'Spent in six months', value: shortMoney(h.spending.spent), note: h.spending.waiting ? `${h.spending.waiting} waiting for approval` : 'Nothing waiting', to: '/spending' }] : []),
    ...(h?.recruitment ? [{ label: 'Open vacancies', value: h.recruitment.open, to: '/recruitment' }] : []),
    ...(h?.payroll ? [{ label: `${format(new Date(h.payroll.year, h.payroll.month - 1, 1), 'MMMM')} payroll`, value: shortMoney(h.payroll.net), note: PAYROLL_STATUS[h.payroll.status].label, to: `/payroll/${h.payroll.id}` }] : []),
  ];
  const charts: ReactNode[] = h ? [
    h.attendance && <Panel key="a" title="Attendance, last three weeks" action={<More to="/reports/attendance">Report</More>}><Chart title="Attendance, last three weeks" kind="line" unit="number" series={['On time', 'Late', 'Absent']} points={h.attendance.days.map((d) => ({ name: format(parseISO(d.day), 'd MMM'), values: [d.present, d.late, d.absent] }))} /></Panel>,
    h.spending && <Panel key="s" title="Spending each month" action={<More to="/reports/spending">Report</More>}><Chart title="Spending each month" kind="columns" unit="money" series={['Paid and approved']} points={h.spending.months.map((m) => ({ name: m.name, values: [m.value] }))} /></Panel>,
    h.budgets && h.budgets.length > 0 && (
      <Panel key="b" title={`${now.slice(0, 4)} budgets`} action={<More to="/spending/budgets" />}>
        <ul className="space-y-3.5">{h.budgets.map((b) => <li key={b.name}><div className="mb-1 flex justify-between gap-4"><span>{b.name}</span><span className="text-[13px] text-muted">{shortMoney(b.used)} of {shortMoney(b.budget)}{b.used > b.budget && <span className="ml-1 font-medium text-danger">over</span>}</span></div><Meter used={b.used} total={b.budget} /></li>)}</ul>
      </Panel>
    ),
    h.people && <Panel key="p" title="People in each department" action={<More to="/reports/people">Report</More>}><Chart title="People in each department" kind="bars" unit="number" series={['People']} points={h.people.byDepartment.map((d) => ({ name: d.name, values: [d.value] }))} /></Panel>,
    h.recruitment && h.recruitment.stages.some((s) => s.value) && <Panel key="r" title="Applicants at each step" action={<More to="/recruitment/applicants" />}><Chart title="Applicants at each step" kind="bars" unit="number" series={['Applicants']} points={h.recruitment.stages.map((s) => ({ name: s.name, values: [s.value] }))} /></Panel>,
  ].filter(Boolean) : [];
  return (
    <Page title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${me.firstName}`} description={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}>
      <div className="space-y-5">
        <FigureStrip items={figures} />
        {home.error && <ErrorState error={home.error} onRetry={() => void home.refetch()} />}
        <div className="grid items-start gap-5 xl:grid-cols-[2fr_1fr]">
          <div className="grid items-start gap-5 lg:grid-cols-2 [&>*:only-child]:col-span-full">
            {home.isPending && [1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-72 rounded-lg" />)}
            {!!waiting?.data.length && <Panel title="Waiting for your answer" action={<More to="/approvals" />} flush className="col-span-full"><ul className="divide-y divide-line">{waiting.data.map((a) => <li key={a.id}><Link to={a.link} className="flex items-center gap-4 px-4 py-3 hover:bg-sunken"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{a.title}</span><span className="block text-[13px] text-muted">{a.requestedBy}, {ago(a.createdAt)}</span></span>{a.amount !== null && <span className="tabular-nums">{money(a.amount)}</span>}<ArrowRight className="size-4 text-muted" /></Link></li>)}</ul></Panel>}
            {charts}
            {h && !charts.length && !waiting?.data.length && <Panel title="Quick links" flush><ul className="divide-y divide-line">{[['Ask for leave', '/leave?new=1'], ['Add an expense', '/spending?new=1'], ['Ask for something to be bought', '/purchasing/requests?new=1'], ['Report a problem', '/tasks?new=1'], ['Your payslips', '/my-pay']].map(([l, to]) => <li key={to}><Link to={to} className="flex items-center justify-between px-4 py-3 hover:bg-sunken">{l}<ArrowRight className="size-4 text-muted" /></Link></li>)}</ul></Panel>}
          </div>
          <div className="space-y-5">
            <ThingsToFinish />
            {!!interviews?.length && (
              <Panel title="Your interviews" flush>
                <ul className="divide-y divide-line">
                  {interviews.map((i) => (
                    <li key={i.id}>
                      <Link to={`/recruitment/applicants/${i.applicationId}`} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-sunken">
                        <span><span className="block font-medium">{i.applicant}</span><span className="block text-[13px] text-muted">{i.title}, {i.vacancy}{i.place && `. ${i.place}`}</span></span>
                        {Date.parse(i.at) < Date.now() ? <Badge tone="warning">Give feedback</Badge> : <span className="text-[13px] whitespace-nowrap text-muted">{format(parseISO(i.at), 'd MMM, HH:mm')}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {!!h?.events.length && <Panel title="Coming up" action={<More to="/calendar">Calendar</More>} flush><ul className="divide-y divide-line">{h.events.map((e) => <li key={e.id}><Link to={`/calendar?day=${format(parseISO(e.startsAt), 'yyyy-MM-dd')}`} className="flex gap-4 px-4 py-3 hover:bg-sunken"><span className="w-20 shrink-0 text-[13px] text-muted">{format(parseISO(e.startsAt), 'EEE d MMM')}<br />{format(parseISO(e.startsAt), 'HH:mm')}</span><span className="min-w-0"><span className="block font-medium">{e.title}</span><span className="block truncate text-[13px] text-muted">{e.place}</span></span></Link></li>)}</ul></Panel>}
            {!!news?.length && <Panel title="News" action={<More to="/news" />} flush><ul className="divide-y divide-line">{news.map((n) => <li key={n.id}><Link to="/news" className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-sunken"><span><span className={n.readAt ? '' : 'font-medium'}>{n.title}</span><span className="block text-[13px] text-muted">{day(n.createdAt)}</span></span>{!n.readAt && <Badge tone="warning">New</Badge>}</Link></li>)}</ul></Panel>}
            <Panel title="Your notifications" action={<More to="/notifications" />} flush>
              <div className="divide-y divide-line">{notes.data?.data.map((n) => <NotificationItem key={n.id} n={n} />)}</div>
              {notes.data?.data.length === 0 && <EmptyState title="You’re up to date" body="Approvals and updates for you will show here." />}
            </Panel>
          </div>
        </div>
      </div>
    </Page>
  );
}
