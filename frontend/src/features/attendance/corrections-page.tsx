import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Punch } from '@kore/contracts';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { api } from '@kore/ui/services/api';
import { ago, clockTime } from '@kore/ui/utils/format';
import { useCan, useMe } from '@/hooks/use-session';
import type { Page as PageOf } from '@/types/api';
import { type Correction, CORRECTION_STATUS, type PersonRef, PUNCH_LABEL } from './types';

type Row = Correction & { employee: PersonRef; entry: { punch: Punch; at: string } | null };

export function CorrectionsPage() {
  const me = useMe();
  const can = useCan();
  const client = useQueryClient();
  const zone = me.organisation.timezone;
  const list = useListState('');
  const [deciding, setDeciding] = useState<{ row: Row; decision: 'APPROVED' | 'REJECTED' } | null>(null);
  const { status } = list.values;
  const all = { status, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['attendance', 'corrections', all], queryFn: () => api.get<PageOf<Row>>('/attendance/corrections', all), placeholderData: keepPreviousData });
  const what = (r: Row) => (r.punch ? `Add “${PUNCH_LABEL[r.punch].toLowerCase()}” at ${clockTime(r.at, zone)}` : `Leave out “${r.entry ? PUNCH_LABEL[r.entry.punch].toLowerCase() : 'an entry'}” at ${clockTime(r.entry?.at, zone)}`);
  const columns: Column<Row>[] = [
    { id: 'employee', header: 'Employee', cell: (r) => <Link to={`/attendance/people/${r.employee.id}?month=${r.workDay.slice(0, 7)}`} className="font-medium hover:underline">{r.employee.name}</Link> },
    { id: 'day', header: 'Day', cell: (r) => format(parseISO(r.workDay), 'EEE d MMM yyyy') },
    { id: 'what', header: 'Correction', cell: what },
    { id: 'reason', header: 'Reason', cell: (r) => r.reason, className: 'max-w-80' },
    { id: 'by', header: 'Asked by', cell: (r) => <span>{r.requestedBy}<span className="block text-[13px] text-muted">{ago(r.createdAt)}</span></span> },
    { id: 'decided', header: 'Checked by', cell: (r) => (r.decidedBy ? <span>{r.decidedBy}{r.decisionNote && <span className="block text-[13px] text-muted">{r.decisionNote}</span>}</span> : <span className="text-muted">Nobody yet</span>) },
    { id: 'status', header: 'Status', cell: (r) => <Badge tone={CORRECTION_STATUS[r.status].tone}>{CORRECTION_STATUS[r.status].label}</Badge> },
  ];
  return (
    <Page title="Attendance corrections" description="Someone other than the person who asked has to check each one.">
      <DataTable
        name="corrections" columns={columns} query={query} list={list} noun={['correction', 'corrections']} searchPlaceholder="Search name" filterKeys={['status']}
        filters={<FilterSelect label="Status" value={status} onChange={(v) => list.set({ status: v })} options={Object.entries(CORRECTION_STATUS).map(([value, s]) => ({ value, label: s.label }))} />}
        rowActions={can('attendance.approve') ? (r) => r.status === 'PENDING' && r.requestedById !== me.id && <span className="flex justify-end gap-1.5"><Button size="sm" onClick={() => setDeciding({ row: r, decision: 'REJECTED' })}>Turn down</Button><Button size="sm" variant="primary" onClick={() => setDeciding({ row: r, decision: 'APPROVED' })}>Approve</Button></span> : undefined}
        empty={{ title: 'No corrections', body: 'Ask for one from a person’s attendance page.' }}
      />
      {deciding && (
        <ConfirmDialog
          open onOpenChange={() => setDeciding(null)} title={deciding.decision === 'APPROVED' ? 'Approve this correction?' : 'Turn this correction down?'} body={<>{deciding.row.employee.name}, {format(parseISO(deciding.row.workDay), 'd MMMM')}: {what(deciding.row)}. Reason given: {deciding.row.reason}</>}
          confirmLabel={deciding.decision === 'APPROVED' ? 'Approve' : 'Turn down'} reasonLabel={deciding.decision === 'REJECTED' ? 'Why' : undefined} success={deciding.decision === 'APPROVED' ? 'Correction approved' : 'Correction turned down'}
          onConfirm={(note) => api.post(`/attendance/corrections/${deciding.row.id}/decision`, { decision: deciding.decision, note: note || null }).then(() => client.invalidateQueries({ queryKey: ['attendance'] }))}
        />
      )}
    </Page>
  );
}
