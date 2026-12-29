import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { ChangeList, DetailList } from '@kore/ui/components/data-display/details';
import { Page } from '@kore/ui/components/shared/page';
import { DatePicker } from '@kore/ui/components/ui/date-picker';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { useCan } from '@/hooks/use-session';
import { api } from '@kore/ui/services/api';
import { dayTime, deviceName } from '@kore/ui/utils/format';
import { type AuditLog, useAuditLogs } from './use-audit';

const nice = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

const COLUMNS: Column<AuditLog>[] = [
  { id: 'summary', header: 'What happened', cell: (l) => <span className="font-medium">{l.summary}</span> },
  { id: 'who', header: 'Who', sort: 'actorName', cell: (l) => l.actorName },
  { id: 'record', header: 'Record', cell: (l) => l.targetLabel },
  { id: 'type', header: 'Type', cell: (l) => nice(l.targetType) },
  { id: 'when', header: 'When', sort: 'createdAt', cell: (l) => <span className="whitespace-nowrap">{dayTime(l.createdAt)}</span> },
  { id: 'ip', header: 'IP address', hiddenByDefault: true, cell: (l) => l.ip },
];

export function AuditLogPage() {
  const can = useCan();
  const list = useListState('createdAt:desc');
  const [open, setOpen] = useState<AuditLog | null>(null);
  const { targetType, from, to } = list.values;
  const filters = { search: list.search, targetType, from, to };
  const query = useAuditLogs({ ...filters, page: list.page, pageSize: list.pageSize, sort: list.sort });
  const types = useQuery({ queryKey: ['audit-types'], queryFn: () => api.get<string[]>('/audit-logs/target-types') });
  return (
    <Page title="Audit log" description="Every important change, who made it and when. Entries can’t be edited or removed.">
      <DataTable
        name="audit-log" columns={COLUMNS} query={query} list={list} noun={['entry', 'entries']} searchPlaceholder="Search people and records"
        filterKeys={['targetType', 'from', 'to']} onRowClick={setOpen}
        filters={
          <>
            <FilterSelect label="Type" value={targetType} onChange={(v) => list.set({ targetType: v })} options={(types.data ?? []).map((t) => ({ value: t, label: nice(t) }))} />
            <DatePicker aria-label="From date" placeholder="From" value={from} max={to} onChange={(v) => list.set({ from: v })} className="w-40" />
            <DatePicker aria-label="To date" placeholder="To" value={to} min={from} onChange={(v) => list.set({ to: v })} className="w-40" />
          </>
        }
        exportTo={can('audit.export') ? { path: '/audit-logs/export', params: filters } : undefined}
        empty={{ title: 'Nothing recorded yet' }}
      />
      <Drawer open={Boolean(open)} onOpenChange={(o) => !o && setOpen(null)} title={open?.summary ?? ''} description={open && `${open.actorName}, ${dayTime(open.createdAt)}`}>
        {open && (
          <div className="space-y-6">
            {open.changes?.length ? <section><h3 className="mb-1 font-semibold">What changed</h3><ChangeList changes={open.changes} /></section> : <p className="text-muted">There are no field changes for this entry.</p>}
            <DetailList className="xl:grid-cols-2" items={[['Record', open.targetLabel], ['Type', nice(open.targetType)], ['IP address', open.ip?.replace('::ffff:', '')], ['Device', open.userAgent && deviceName(open.userAgent)], ['Action', open.action], ['Reference', open.requestId]]} />
          </div>
        )}
      </Drawer>
    </Page>
  );
}
