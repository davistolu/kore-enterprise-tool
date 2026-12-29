import { addDays, format, parseISO } from 'date-fns';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { DayStatus } from '@kore/contracts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router';
import { type Column, DataTable } from '@kore/ui/components/data-display/data-table';
import { FigureStrip } from '@kore/ui/components/data-display/details';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { DatePicker } from '@kore/ui/components/ui/date-picker';
import { Badge } from '@kore/ui/components/ui/display';
import { Picker } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { api } from '@kore/ui/services/api';
import { useUiStore } from '@kore/ui/stores/ui-store';
import { clockTime, duration } from '@kore/ui/utils/format';
import { useCan, useMe } from '@/hooks/use-session';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { DAY_STATUS, type DayRow } from './types';

type Row = DayRow & { id: string };

function columns(zone: string): Column<Row>[] {
  const quiet = <span className="text-muted">None</span>;
  return [
    { id: 'employee', header: 'Employee', className: 'whitespace-nowrap', cell: (r) => <span><span className="block font-medium">{r.employee.name}</span><span className="block text-[13px] text-muted">{r.employee.staffNumber}</span></span> },
    { id: 'department', header: 'Department', cell: (r) => r.employee.department.name },
    { id: 'branch', header: 'Branch', hiddenByDefault: true, cell: (r) => r.employee.branch.name },
    { id: 'shift', header: 'Shift', cell: (r) => (r.shift ? `${r.shift.start} to ${r.shift.end}` : <span className="text-muted">No fixed hours</span>) },
    { id: 'in', header: 'In', cell: (r) => clockTime(r.firstIn, zone) || quiet },
    { id: 'out', header: 'Out', cell: (r) => clockTime(r.lastOut, zone) || quiet },
    { id: 'worked', header: 'Worked', cell: (r) => (r.workedMinutes ? duration(r.workedMinutes) : quiet) },
    { id: 'late', header: 'Late by', cell: (r) => (r.lateMinutes ? <span className="text-warning">{duration(r.lateMinutes)}</span> : quiet) },
    { id: 'early', header: 'Left early by', hiddenByDefault: true, cell: (r) => (r.earlyMinutes ? duration(r.earlyMinutes) : quiet) },
    { id: 'overtime', header: 'Overtime', cell: (r) => (r.overtimeMinutes ? duration(r.overtimeMinutes) : quiet) },
    { id: 'status', header: 'Status', cell: (r) => <span className="flex gap-1.5"><Badge tone={DAY_STATUS[r.status].tone}>{DAY_STATUS[r.status].label}</Badge>{r.corrected && <Badge>Corrected</Badge>}{r.simulated && <Badge tone="info">Simulated</Badge>}</span> },
  ];
}

export function DailyPage() {
  const me = useMe();
  const can = useCan();
  const navigate = useNavigate();
  const list = useListState('');
  const branch = useUiStore((s) => s.branch);
  const today = useQuery({ queryKey: ['attendance', 'today'], queryFn: () => api.get<{ day: string }>('/attendance/today') }).data?.day;
  const { departmentId, departmentName } = list.values;
  const day = list.values.day ?? today;
  const filters = { day, branchId: branch?.id };
  const all = { ...filters, departmentId, search: list.search, page: list.page, pageSize: list.pageSize };
  const live = day === today ? 30_000 : false;
  const query = useQuery({
    queryKey: ['attendance', 'days', all], enabled: !!day, placeholderData: keepPreviousData, refetchInterval: live,
    queryFn: async () => {
      const p = await api.get<PageOf<DayRow>>('/attendance/days', all);
      return { ...p, data: p.data.map((r) => ({ ...r, id: r.employee.id })) };
    },
  });
  const totals = useQuery({ queryKey: ['attendance', 'totals', filters], enabled: !!day, refetchInterval: live, queryFn: () => api.get<{ people: number; counts: Record<DayStatus, number> }>('/attendance/totals', filters) }).data;
  const n = (...s: DayStatus[]) => totals && s.reduce((t, k) => t + totals.counts[k], 0);
  const move = (by: number) => day && list.set({ day: format(addDays(parseISO(day), by), 'yyyy-MM-dd') });
  const month = day?.slice(0, 8);
  return (
    <Page
      title="Daily attendance" description={day && (day === today ? 'Today, updated as people arrive and leave.' : format(parseISO(day), 'EEEE d MMMM yyyy'))}
      actions={
        <div className="flex items-center gap-1.5">
          <Button size="icon" aria-label="Day before" icon={<ChevronLeft />} onClick={() => move(-1)} />
          <DatePicker value={day ?? ''} max={today} onChange={(v) => list.set({ day: v || null })} />
          <Button size="icon" aria-label="Day after" icon={<ChevronRight />} disabled={!day || day === today} onClick={() => move(1)} />
        </div>
      }
    >
      <div className="space-y-5">
        <FigureStrip items={[{ label: 'People', value: totals?.people }, { label: 'At work now', value: n('WORKING') }, { label: 'Finished', value: n('PRESENT', 'LATE', 'NOT_CHECKED_OUT') }, { label: 'Not in yet', value: n('EXPECTED') }, { label: 'Absent', value: n('ABSENT') }, { label: 'On leave', value: n('ON_LEAVE') }, { label: 'Day off', value: n('DAY_OFF', 'HOLIDAY') }]} />
        <DataTable
          name="attendance-days" columns={columns(me.organisation.timezone)} query={query} list={list} noun={['person', 'people']} searchPlaceholder="Search name or staff number" filterKeys={['departmentId', 'departmentName']}
          filters={can('organisation.view') && <Picker aria-label="Department" className="w-48" value={departmentId ? { id: departmentId, name: departmentName ?? 'Department' } : null} onChange={(d) => list.set({ departmentId: d?.id, departmentName: d?.name })} source={recordSource('departments')} placeholder="Department: any" noneLabel="Any department" />}
          onRowClick={(r) => void navigate(`/attendance/people/${r.id}`)}
          exportTo={can('attendance.export') && day ? { path: '/attendance/export', params: { from: `${month}01`, to: day, branchId: branch?.id } } : undefined}
          empty={{ title: 'Nobody to show', body: 'People appear here from their start date.' }}
        />
        {can('attendance.export') && <p className="text-[13px] text-muted">Export gives one line per person, from the start of the month to the day shown.</p>}
      </div>
    </Page>
  );
}
