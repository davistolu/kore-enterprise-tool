import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { PickerField, SelectField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel, Skeleton } from '@kore/ui/components/ui/display';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { optionalPick, optionalText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { dayTime, fullName } from '@kore/ui/utils/format';
import { useCan } from '@/hooks/use-session';
import { employeeSource, recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import type { Rule } from './types';

const who = (r: Rule) => (r.employee ? fullName(r.employee) : `Everyone in ${r.department?.name}`);
const place = (r: Rule) => r.door?.name ?? r.zone?.name ?? '';
const period = (r: Rule) => (r.validFrom && r.validUntil ? `${dayTime(r.validFrom)} to ${dayTime(r.validUntil)}` : r.validUntil ? `Until ${dayTime(r.validUntil)}` : r.validFrom ? `From ${dayTime(r.validFrom)}` : 'Always');
const over = (r: Rule) => r.endedAt !== null || (r.validUntil !== null && Date.parse(r.validUntil) <= Date.now());

const schema = z
  .object({ who: z.enum(['person', 'department']), employee: optionalPick, department: optionalPick, where: z.enum(['door', 'zone']), door: optionalPick, zone: optionalPick, hours: optionalPick, from: z.string(), until: z.string(), note: optionalText(300) })
  .superRefine((v, c) => {
    const need = (path: string, ok: unknown) => { if (!ok) c.addIssue({ code: 'custom', path: [path], message: 'Choose one.' }); };
    if (v.who === 'person') need('employee', v.employee);
    else need('department', v.department);
    if (v.where === 'door') need('door', v.door);
    else need('zone', v.zone);
    if (v.from && v.until && v.until <= v.from) c.addIssue({ code: 'custom', path: ['until'], message: 'Choose a later time.' });
  });
const moment = (v: string) => (v ? new Date(v).toISOString() : null);

function RuleForm({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { who: 'person', employee: null, department: null, where: 'door', door: null, zone: null, hours: null, from: '', until: '', note: '' } });
  const c = form.control;
  const [kind, spot] = useWatch({ control: c, name: ['who', 'where'] });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title="Give door access" saveLabel="Give access" success="Access given. The office is being told." fieldNames={{ employeeId: 'employee', departmentId: 'department', doorId: 'door', zoneId: 'zone', hoursId: 'hours', validFrom: 'from', validUntil: 'until' }}
      onSave={async (v) => {
        await api.post('/access-rules', { employeeId: v.who === 'person' ? v.employee?.id : null, departmentId: v.who === 'department' ? v.department?.id : null, doorId: v.where === 'door' ? v.door?.id : null, zoneId: v.where === 'zone' ? v.zone?.id : null, hoursId: v.hours?.id ?? null, validFrom: moment(v.from), validUntil: moment(v.until), note: v.note });
        onSaved();
      }}
    >
      <SelectField control={c} name="who" label="For" className="half" options={[{ value: 'person', label: 'One person' }, { value: 'department', label: 'A whole department' }]} placeholder="" />
      {kind === 'person' ? <PickerField control={c} name="employee" label="Person" source={employeeSource} required className="half" /> : <PickerField control={c} name="department" label="Department" source={recordSource('departments')} hint="People who join later get it too." required className="half" />}
      <SelectField control={c} name="where" label="To" className="half" options={[{ value: 'door', label: 'One door' }, { value: 'zone', label: 'A zone' }]} placeholder="" />
      {spot === 'door' ? <PickerField control={c} name="door" label="Door" source={recordSource('doors')} required className="half" /> : <PickerField control={c} name="zone" label="Zone" source={recordSource('access-zones')} required className="half" />}
      <PickerField control={c} name="hours" label="When" source={recordSource('access-hours')} noneLabel="Any time" placeholder="Any time" />
      <TextField control={c} name="from" type="datetime-local" label="Starts" hint="Leave empty to start now." className="half" />
      <TextField control={c} name="until" type="datetime-local" label="Ends" hint="For contractors and temporary work." className="half" />
      <TextField control={c} name="note" label="Note" />
    </FormDrawer>
  );
}

const EndRule = ({ rule, onClose, onDone }: { rule: Rule; onClose: () => void; onDone: () => void }) => (
  <ConfirmDialog open onOpenChange={onClose} danger title={`Stop ${who(rule)} using ${place(rule)}?`} body="The office is told straight away. Each door stops letting them in once its controller has the change." reasonLabel="Reason" confirmLabel="Stop access" success="Access stopped" onConfirm={(reason) => api.post(`/access-rules/${rule.id}/end`, { reason }).then(onDone)} />
);

const COLUMNS: Column<Rule>[] = [
  { id: 'who', header: 'Who', cell: (r) => <span><span className="block font-medium">{who(r)}</span>{r.employee && <span className="block text-[13px] text-muted">{r.employee.staffNumber}</span>}</span> },
  { id: 'where', header: 'Can use', cell: (r) => <span>{place(r)}{r.zone && <Badge className="ml-2">Zone</Badge>}</span> },
  { id: 'branch', header: 'Branch', cell: (r) => (r.door ?? r.zone)?.branch.name },
  { id: 'hours', header: 'When', cell: (r) => r.hours?.name ?? 'Any time' },
  { id: 'period', header: 'Period', cell: period },
  { id: 'by', header: 'Given by', cell: (r) => <span>{r.createdBy}<span className="block text-[13px] text-muted">{dayTime(r.createdAt)}</span></span> },
  { id: 'state', header: 'Status', cell: (r) => (over(r) ? <span><Badge>Ended</Badge>{r.endReason && <span className="block text-[13px] text-muted">{r.endReason}</span>}</span> : r.validFrom && Date.parse(r.validFrom) > Date.now() ? <Badge tone="info">Not started</Badge> : <Badge tone="success">Active</Badge>) },
];

export function AccessPage() {
  const can = useCan();
  const client = useQueryClient();
  const list = useListState('createdAt:desc');
  const [ending, setEnding] = useState<Rule | null>(null);
  const state = list.values.state ?? 'CURRENT';
  const all = { search: list.search, state: state === 'ALL' ? undefined : state, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['access-rules', all], queryFn: () => api.get<PageOf<Rule>>('/access-rules', all), placeholderData: keepPreviousData });
  const refresh = () => { for (const k of ['access-rules', 'doors']) void client.invalidateQueries({ queryKey: [k] }); };
  const give = can('doors.grant');
  const add = <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Give access</Button>;
  const adding = give && list.values.new === '1';
  return (
    <Page title="Who can enter" description="Nobody can open a door until they are given access here. Cards alone open nothing." actions={give && add}>
      <DataTable
        name="access-rules" columns={COLUMNS} query={query} list={list} noun={['rule', 'rules']} searchPlaceholder="Search people, departments and doors" filterKeys={['state']}
        filters={<FilterSelect label="Status" value={list.values.state} onChange={(v) => list.set({ state: v })} options={[{ value: 'ENDED', label: 'Ended' }, { value: 'ALL', label: 'All, including ended' }]} />}
        rowActions={give ? (r) => (over(r) ? null : <Button size="sm" className="text-danger" onClick={() => setEnding(r)}>Stop</Button>) : undefined}
        empty={{ title: 'Nobody has door access yet', body: 'Give a person or a department access to a door or a zone.', action: give && add }}
      />
      {adding && <RuleForm open onClose={() => list.set({ new: null })} onSaved={refresh} />}
      {ending && <EndRule rule={ending} onClose={() => setEnding(null)} onDone={refresh} />}
    </Page>
  );
}

/** Short list for one person or one door. */
export function RuleList({ filter, show }: { filter: { employeeId?: string; doorId?: string }; show: 'who' | 'where' }) {
  const { data, error, refetch } = useQuery({ queryKey: ['access-rules', filter], queryFn: () => api.get<PageOf<Rule>>('/access-rules', { ...filter, state: 'CURRENT', pageSize: 100 }) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <div className="p-4"><Skeleton className="h-10" /></div>;
  if (!data.data.length) return <EmptyState title={show === 'who' ? 'Nobody can open this door' : 'No door access'} body="Give access under Doors, Who can enter." />;
  return (
    <ul className="divide-y divide-line">
      {data.data.map((r) => (
        <li key={r.id} className="px-4 py-2.5">
          <span className="font-medium">{show === 'who' ? who(r) : place(r)}</span>
          <span className="block text-[13px] text-muted">{[r.hours?.name ?? 'Any time', period(r) !== 'Always' && period(r), show === 'where' && r.department && `Through ${r.department.name}`, show === 'who' && r.zone && `Through ${r.zone.name}`].filter(Boolean).join(' · ')}</span>
        </li>
      ))}
    </ul>
  );
}

export const EmployeeDoors = ({ id, name }: { id: string; name: string }) => <Panel title="Doors" description={`What ${name} can open with a working card.`} flush><RuleList filter={{ employeeId: id }} show="where" /></Panel>;
