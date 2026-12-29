import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CARD_TECHNOLOGIES, showUid } from '@kore/contracts';
import { Link } from 'react-router';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { api } from '@kore/ui/services/api';
import { day, fullName } from '@kore/ui/utils/format';
import type { Page as PageOf } from '@/types/api';
import { useCan } from '@/hooks/use-session';
import { type Card, CARD_STATUS, CardDetails, Simulated } from './card-panel';
import { GiveCard } from './give-card';

const COLUMNS: Column<Card>[] = [
  { id: 'employee', header: 'Employee', sort: 'employee', cell: (c) => <span><span className="block font-medium">{fullName(c.employee)}</span><span className="block text-[13px] text-muted">{c.employee.staffNumber}</span></span> },
  { id: 'department', header: 'Department', cell: (c) => c.employee.department.name },
  { id: 'branch', header: 'Branch', cell: (c) => c.employee.branch.name },
  { id: 'uid', header: 'Card number', cell: (c) => <span className="flex items-center gap-2 tabular-nums">{showUid(c.uid)} {c.simulated && <Simulated />}</span> },
  { id: 'type', header: 'Type', cell: (c) => CARD_TECHNOLOGIES[c.technology].label },
  { id: 'given', header: 'Given out', sort: 'registeredAt', cell: (c) => day(c.registeredAt), className: 'whitespace-nowrap' },
  { id: 'status', header: 'Status', sort: 'status', cell: (c) => <Badge tone={CARD_STATUS[c.status].tone}>{CARD_STATUS[c.status].label}</Badge> },
];

export function CardsPage() {
  const list = useListState('registeredAt:desc');
  const can = useCan();
  const [giving, setGiving] = useState(false);
  const [open, setOpen] = useState<Card | null>(null);
  const { status } = list.values;
  const all = { search: list.search, status, page: list.page, pageSize: list.pageSize, sort: list.sort };
  const query = useQuery({ queryKey: ['cards', 'list', all], queryFn: () => api.get<PageOf<Card>>('/cards', all), placeholderData: keepPreviousData });
  return (
    <Page title="Staff cards" description="Scan a card to give it to someone. Suspend or cancel one that is missing." actions={can('cards.manage') && <Button variant="primary" onClick={() => setGiving(true)}>Give someone a card</Button>}>
      <DataTable
        name="cards" columns={COLUMNS} query={query} list={list} noun={['card', 'cards']} searchPlaceholder="Search name or card number" filterKeys={['status']}
        filters={<FilterSelect label="Status" value={status} onChange={(v) => list.set({ status: v })} options={Object.entries(CARD_STATUS).map(([value, s]) => ({ value, label: s.label }))} />}
        onRowClick={setOpen} empty={{ title: 'No staff cards yet', body: 'Give someone a card to see it here.' }}
      />
      <GiveCard open={giving} onOpenChange={setGiving} />
      <Drawer open={!!open} onOpenChange={() => setOpen(null)} title={open ? fullName(open.employee) : ''} description={open && <>{open.employee.staffNumber}, <Link to={`/people/${open.employee.id}`} className="text-brand hover:underline">open their record</Link></>}>{open && <CardDetails id={open.id} />}</Drawer>
    </Page>
  );
}
