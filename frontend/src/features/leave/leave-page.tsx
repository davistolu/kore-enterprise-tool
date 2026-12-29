import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { Picker } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { api } from '@kore/ui/services/api';
import { useUiStore } from '@kore/ui/stores/ui-store';
import { ago } from '@kore/ui/utils/format';
import { useCan, useMe } from '@/hooks/use-session';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { LeaveBalances } from './balances';
import { LeaveForm } from './request-form';
import { days, LEAVE_STATUS, type LeaveRequest, span } from './types';

const COLUMNS: Column<LeaveRequest>[] = [
  { id: 'employee', header: 'Employee', className: 'whitespace-nowrap', cell: (r) => <span><Link to={`/people/${r.employee.id}`} className="font-medium hover:underline">{r.employee.name}</Link><span className="block text-[13px] text-muted">{r.employee.department.name}</span></span> },
  { id: 'branch', header: 'Branch', hiddenByDefault: true, cell: (r) => r.employee.branch.name },
  { id: 'type', header: 'Leave', cell: (r) => <span>{r.type.name}{!r.type.paid && <span className="block text-[13px] text-muted">Unpaid</span>}</span> },
  { id: 'dates', header: 'Dates', className: 'whitespace-nowrap', cell: (r) => span(r.from, r.to) },
  { id: 'days', header: 'Working days', align: 'right', cell: (r) => String(r.days) },
  { id: 'reason', header: 'Reason', className: 'max-w-72', cell: (r) => r.reason ?? <span className="text-muted">None given</span> },
  { id: 'asked', header: 'Asked by', cell: (r) => <span>{r.requestedBy}<span className="block text-[13px] text-muted">{ago(r.createdAt)}</span></span> },
  { id: 'status', header: 'Status', cell: (r) => <span><Badge tone={LEAVE_STATUS[r.status].tone}>{LEAVE_STATUS[r.status].label}</Badge>{r.decidedBy && <span className="block text-[13px] text-muted">{r.decidedBy}{r.decisionNote && `: ${r.decisionNote}`}</span>}</span> },
];

const ACTIONS = {
  APPROVED: { title: 'Approve this leave?', label: 'Approve', done: 'Leave approved' },
  REJECTED: { title: 'Turn this leave down?', label: 'Turn down', done: 'Leave turned down' },
  CANCELLED: { title: 'Cancel this leave?', label: 'Cancel leave', done: 'Leave cancelled' },
} as const;

export function LeavePage() {
  const me = useMe();
  const can = useCan();
  const client = useQueryClient();
  const list = useListState('');
  const branch = useUiStore((s) => s.branch);
  const [acting, setActing] = useState<{ row: LeaveRequest; to: keyof typeof ACTIONS } | null>(null);
  const { status, mine, typeId, typeName } = list.values;
  const filters = { status, typeId, mine: mine || undefined, search: list.search, branchId: branch?.id };
  const all = { ...filters, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['leave', 'list', all], queryFn: () => api.get<PageOf<LeaveRequest>>('/leave', all), placeholderData: keepPreviousData });
  const waiting = useQuery({ queryKey: ['leave', 'waiting'], queryFn: () => api.get<PageOf<LeaveRequest>>('/leave', { mine: true, pageSize: 1 }) }).data?.meta.total;
  const onlyOwn = me.permissions['leave.view'] === 'OWN';
  const refresh = () => { for (const k of ['leave', 'attendance', 'audit-logs']) void client.invalidateQueries({ queryKey: [k] }); };
  const add = can('leave.request') && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Ask for leave</Button>;
  const a = acting && ACTIONS[acting.to];
  return (
    <Page title="Leave requests" description={onlyOwn ? 'Your leave, and what you have left this year.' : 'Requests go to the person’s manager first. Nobody can approve their own.'} actions={add}>
      <div className="space-y-5">
        {onlyOwn && me.employee && <LeaveBalances employeeId={me.employee.id} name={`${me.firstName} ${me.lastName}`} own working hideRequests />}
        <DataTable
          name="leave" columns={COLUMNS} query={query} list={list} noun={['request', 'requests']} searchPlaceholder="Search name or staff number" filterKeys={['status', 'mine', 'typeId', 'typeName']}
          filters={
            <>
              {(!!waiting || !!mine) && <Button aria-pressed={!!mine} variant={mine ? 'primary' : 'secondary'} onClick={() => list.set({ mine: mine ? null : 'true', status: null })}>Waiting for me{waiting ? ` (${waiting})` : ''}</Button>}
              <FilterSelect label="Status" value={status} onChange={(v) => list.set({ status: v })} options={Object.entries(LEAVE_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
              <Picker aria-label="Kind of leave" className="w-44" value={typeId ? { id: typeId, name: typeName ?? 'Leave' } : null} onChange={(t) => list.set({ typeId: t?.id, typeName: t?.name })} source={recordSource('leave-types')} placeholder="Leave: any" noneLabel="Any leave" />
            </>
          }
          rowActions={(r) => (
            <span className="flex justify-end gap-1.5">
              {r.canDecide && <><Button size="sm" onClick={() => setActing({ row: r, to: 'REJECTED' })}>Turn down</Button><Button size="sm" variant="primary" onClick={() => setActing({ row: r, to: 'APPROVED' })}>Approve</Button></>}
              {r.canCancel && !r.canDecide && <Button size="sm" onClick={() => setActing({ row: r, to: 'CANCELLED' })}>Cancel</Button>}
            </span>
          )}
          exportTo={can('leave.export') ? { path: '/leave/export', params: filters } : undefined}
          empty={{ title: mine ? 'Nothing is waiting for you' : 'No leave requests', body: mine ? 'Requests you can answer appear here.' : 'Requests appear here once someone asks.', action: !mine && add }}
        />
      </div>
      {can('leave.request') && <LeaveForm key={`new-${list.values.new}`} open={list.values.new === '1'} onClose={() => list.set({ new: null })} onSaved={refresh} />}
      {acting && a && (
        <ConfirmDialog
          open onOpenChange={() => setActing(null)} title={a.title} body={<>{acting.row.employee.name}: {acting.row.type.name.toLowerCase()}, {span(acting.row.from, acting.row.to)} ({days(acting.row.days)}).{acting.to === 'CANCELLED' && ' The days go back to their balance.'}</>}
          confirmLabel={a.label} danger={acting.to !== 'APPROVED'} reasonLabel={acting.to === 'APPROVED' ? undefined : 'Reason'} success={a.done}
          onConfirm={(note) => (acting.to === 'CANCELLED' ? api.post(`/leave/${acting.row.id}/cancel`, { reason: note || null }) : api.post(`/leave/${acting.row.id}/decision`, { decision: acting.to, note: note || null })).then(refresh)}
        />
      )}
    </Page>
  );
}
