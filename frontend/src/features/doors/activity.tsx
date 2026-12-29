import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { REFUSALS } from '@kore/contracts';
import { Link } from 'react-router';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { Page } from '@kore/ui/components/shared/page';
import { Badge } from '@kore/ui/components/ui/display';
import { DatePicker } from '@kore/ui/components/ui/date-picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { api } from '@kore/ui/services/api';
import { dayTime, fullName } from '@kore/ui/utils/format';
import { Simulated } from '@/features/cards/card-panel';
import type { Page as PageOf } from '@/types/api';
import { DOOR_STATES, type DoorEvent } from './types';

export function Outcome({ event: e }: { event: DoorEvent }) {
  if (e.granted === null) {
    const s = DOOR_STATES[e.state ?? ''];
    return <span><Badge tone={s?.tone}>{s?.label ?? e.state}</Badge>{e.note && <span className="ml-2 text-ink-soft">{e.note}</span>}</span>;
  }
  if (e.granted) return <Badge tone="success">{e.decidedBy === 'OPERATOR' ? 'Opened by hand' : 'Let in'}</Badge>;
  return <span><Badge tone="danger">Refused</Badge>{e.reason && <span className="ml-2 text-ink-soft">{REFUSALS[e.reason]}</span>}</span>;
}
export const whoAt = (e: DoorEvent) => (e.employee ? <Link to={`/people/${e.employee.id}`} className="font-medium hover:underline" onClick={(x) => x.stopPropagation()}>{fullName(e.employee)}</Link> : e.byName ? e.byName : e.granted === null ? <span className="text-muted">The door</span> : <span className="text-muted">Unknown card</span>);

const COLUMNS: Column<DoorEvent>[] = [
  { id: 'at', header: 'When', cell: (e) => dayTime(e.at), className: 'whitespace-nowrap' },
  { id: 'door', header: 'Door', cell: (e) => <span className="font-medium">{e.door.name}</span> },
  { id: 'branch', header: 'Branch', cell: (e) => e.door.branch.name },
  { id: 'who', header: 'Who', cell: whoAt },
  { id: 'what', header: 'What happened', cell: (e) => <Outcome event={e} /> },
  { id: 'simulated', header: '', cell: (e) => e.simulated && <Simulated /> },
];

export function ActivityPage() {
  const list = useListState('at:desc');
  const { kind, from, to } = list.values;
  const all = { search: list.search, kind, from, to, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['doors', 'events', all], queryFn: () => api.get<PageOf<DoorEvent>>('/doors/events', all), placeholderData: keepPreviousData, refetchInterval: 15_000 });
  return (
    <Page title="Door activity" description="Everyone let in or refused, and what happened to each door. Entries can’t be edited or removed.">
      <DataTable
        name="door-events" columns={COLUMNS} query={query} list={list} noun={['entry', 'entries']} searchPlaceholder="Search people and doors" filterKeys={['kind', 'from', 'to']}
        filters={<>
          <FilterSelect label="Show" value={kind} onChange={(v) => list.set({ kind: v })} options={[{ value: 'GRANTED', label: 'Let in' }, { value: 'REFUSED', label: 'Refused' }, { value: 'DOOR', label: 'Door changes' }]} />
          <DatePicker aria-label="From date" placeholder="From" value={from} max={to} onChange={(v) => list.set({ from: v })} className="w-40" />
          <DatePicker aria-label="To date" placeholder="To" value={to} min={from} onChange={(v) => list.set({ to: v })} className="w-40" />
        </>}
        empty={{ title: 'No door activity yet', body: 'It appears here as people use the doors.' }}
      />
    </Page>
  );
}
