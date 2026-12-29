import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCw } from 'lucide-react';
import { Link } from 'react-router';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Avatar, Badge, Skeleton } from '@kore/ui/components/ui/display';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { api } from '@kore/ui/services/api';
import { ago, day } from '@kore/ui/utils/format';
import { Simulated } from '@/features/cards/card-panel';
import { photoOf } from '@/features/people/photo';
import { useCan } from '@/hooks/use-session';
import type { Page as PageOf } from '@/types/api';
import { IdCardDetails } from './id-card-panel';
import { type IdCard, idCardState, PRINT_STATUS, type PrintJob } from './types';

const CARDS: Column<IdCard>[] = [
  { id: 'name', header: 'Name', sort: 'name', cell: (c) => <span className="flex items-center gap-3"><Avatar name={c.name} src={photoOf(c.employee)} /><span><span className="block font-medium">{c.name}</span><span className="block text-[13px] text-muted">{c.staffNumber}</span></span></span> },
  { id: 'position', header: 'Job position', cell: (c) => c.position ?? <span className="text-muted">Not on the card</span> },
  { id: 'department', header: 'Department', cell: (c) => c.department },
  { id: 'branch', header: 'Branch', cell: (c) => c.employee.branch.name },
  { id: 'made', header: 'Made', sort: 'createdAt', cell: (c) => day(c.createdAt), className: 'whitespace-nowrap' },
  { id: 'until', header: 'Good until', sort: 'validUntil', cell: (c) => day(c.validUntil), className: 'whitespace-nowrap' },
  { id: 'print', header: 'Printing', cell: (c) => (c.lastPrint ? <Badge tone={PRINT_STATUS[c.lastPrint.status].tone}>{PRINT_STATUS[c.lastPrint.status].label}</Badge> : <span className="text-muted">Not yet</span>) },
  { id: 'status', header: 'Status', cell: (c) => <span className="flex items-center gap-2"><Badge tone={idCardState(c).tone}>{idCardState(c).label}</Badge>{c.changed.length > 0 && <Badge tone="warning">Out of date</Badge>}</span> },
];

function OneCard({ id }: { id: string }) {
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['id-cards', id], queryFn: () => api.get<IdCard>(`/id-cards/${id}`), refetchInterval: (q) => (['PENDING', 'PROCESSING'].includes(q.state.data?.lastPrint?.status ?? '') ? 3_000 : false) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return isPending ? <Skeleton className="h-96" /> : <IdCardDetails card={data} />;
}

export function IdCardsPage() {
  const list = useListState('createdAt:desc');
  const [open, setOpen] = useState<IdCard | null>(null);
  const { status } = list.values;
  const all = { search: list.search, status, page: list.page, pageSize: list.pageSize, sort: list.sort };
  const query = useQuery({ queryKey: ['id-cards', 'list', all], queryFn: () => api.get<PageOf<IdCard>>('/id-cards', all), placeholderData: keepPreviousData });
  return (
    <Page title="ID cards" description="Printed cards with a photo and a QR code that shows whether the card is still good. Make one from an employee’s record.">
      <DataTable
        name="id-cards" columns={CARDS} query={query} list={list} noun={['ID card', 'ID cards']} searchPlaceholder="Search name or staff number" filterKeys={['status']}
        filters={<FilterSelect label="Status" value={status} onChange={(v) => list.set({ status: v })} options={[{ value: 'ACTIVE', label: 'Good' }, { value: 'CANCELLED', label: 'Cancelled' }]} />}
        onRowClick={setOpen} empty={{ title: 'No ID cards yet', body: 'Open an employee’s record, add their passport photo, then make the card.' }}
      />
      <Drawer open={!!open} onOpenChange={() => setOpen(null)} className="max-w-3xl" title={open?.name ?? ''} description={open && <>{open.staffNumber}, <Link to={`/people/${open.employee.id}`} className="text-brand hover:underline">open their record</Link></>}>{open && <OneCard id={open.id} />}</Drawer>
    </Page>
  );
}

const JOBS: Column<PrintJob>[] = [
  { id: 'card', header: 'ID card', cell: (j) => <span><Link to={`/people/${j.idCard.employeeId}`} className="block font-medium hover:underline">{j.idCard.name}</Link><span className="block text-[13px] text-muted">{j.idCard.staffNumber}{j.copies > 1 && `, ${j.copies} copies`}</span></span> },
  { id: 'printer', header: 'Printer', cell: (j) => <span className="flex items-center gap-2">{j.device.name} {j.simulated && <Simulated />}</span> },
  { id: 'office', header: 'Branch', cell: (j) => j.device.server.branch.name },
  { id: 'by', header: 'Sent by', cell: (j) => j.requestedBy },
  { id: 'when', header: 'Sent', cell: (j) => ago(j.createdAt), className: 'whitespace-nowrap' },
  { id: 'status', header: 'Status', cell: (j) => <span><Badge tone={PRINT_STATUS[j.status].tone}>{PRINT_STATUS[j.status].label}</Badge>{j.detail && <span className="mt-1 block max-w-md text-[13px] text-muted">{j.detail}</span>}</span> },
];

export function PrintingPage() {
  const can = useCan();
  const client = useQueryClient();
  const list = useListState('createdAt:desc');
  const [ask, setAsk] = useState<{ job: PrintJob; again: boolean } | null>(null);
  const { status } = list.values;
  const all = { search: list.search, status, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['print-jobs', 'list', all], queryFn: () => api.get<PageOf<PrintJob>>('/print-jobs', all), placeholderData: keepPreviousData, refetchInterval: (q) => (q.state.data?.data.some((j) => j.status === 'PENDING' || j.status === 'PROCESSING') ? 4_000 : 30_000) });
  const refresh = () => {
    for (const key of ['print-jobs', 'id-cards']) void client.invalidateQueries({ queryKey: [key] });
  };
  return (
    <Page title="Printing" description="Cards sent to the offices’ printers.">
      <DataTable
        name="print-jobs" columns={JOBS} query={query} list={list} noun={['card', 'cards']} searchPlaceholder="Search name or staff number" filterKeys={['status']}
        filters={<FilterSelect label="Status" value={status} onChange={(v) => list.set({ status: v })} options={Object.entries(PRINT_STATUS).map(([value, s]) => ({ value, label: s.label }))} />}
        rowActions={can('cards.manage') ? (j) => (j.status === 'PENDING' ? <Button size="sm" onClick={() => setAsk({ job: j, again: false })}>Cancel</Button> : j.status === 'FAILED' && j.idCard.status === 'ACTIVE' ? <Button size="sm" icon={<RotateCw />} onClick={() => setAsk({ job: j, again: true })}>Try again</Button> : null) : undefined}
        empty={{ title: 'Nothing has been printed yet', body: 'Print an ID card from an employee’s record, and follow it here.' }}
      />
      {ask && (
        <ConfirmDialog
          open onOpenChange={() => setAsk(null)} title={ask.again ? `Print ${ask.job.idCard.name}’s card again?` : `Don’t print ${ask.job.idCard.name}’s card?`} confirmLabel={ask.again ? 'Print again' : 'Cancel printing'} danger={!ask.again} success={ask.again ? 'Sent to the printer' : 'Printing cancelled'}
          body={ask.again ? `Check that ${ask.job.device.name} is ready and that no card came out the first time.` : 'It hasn’t started yet, so no card is wasted. The ID card itself stays good.'}
          onConfirm={() => (ask.again ? api.post(`/id-cards/${ask.job.idCard.id}/print`, { deviceId: ask.job.device.id, copies: ask.job.copies }) : api.post(`/print-jobs/${ask.job.id}/cancel`)).then(refresh)}
        />
      )}
    </Page>
  );
}
