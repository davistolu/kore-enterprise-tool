import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { Column } from '@kore/ui/components/data-display/data-table';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { DateField, PickerField, SwitchField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import { Panel, Skeleton } from '@kore/ui/components/ui/display';
import type { Option } from '@kore/ui/components/ui/picker';
import { code, optionalPick, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { recordSource } from '@/services/record-sources';
import { days, type Holiday, type LeaveType } from './types';

const COLUMNS: Column<LeaveType>[] = [
  { id: 'name', header: 'Leave', sort: 'name', cell: (t) => <span><span className="block font-medium">{t.name}</span>{t.description && <span className="block text-[13px] text-muted">{t.description}</span>}</span> },
  { id: 'code', header: 'Code', sort: 'code', cell: (t) => t.code },
  { id: 'days', header: 'Days a year', cell: (t) => (t.daysPerYear === null ? 'No limit' : days(t.daysPerYear)) },
  { id: 'carry', header: 'Moves to next year', cell: (t) => (t.carryOverDays ? `Up to ${days(t.carryOverDays)}` : 'None') },
  { id: 'notice', header: 'Notice', cell: (t) => (t.noticeDays ? days(t.noticeDays) : 'None') },
  { id: 'paid', header: 'Paid', cell: (t) => (t.paid ? 'Yes' : 'No') },
];

const half = z.string().regex(/^\d+([.,][05])?$/, 'Enter whole or half days.').refine((v) => Number(v.replace(',', '.')) <= 366, 'Enter 366 or less.');
const schema = z.object({ name: requiredText(80), code, description: optionalText(300), daysPerYear: z.union([z.literal(''), half.refine((v) => Number(v.replace(',', '.')) > 0, 'Leave it empty for no limit.')]), carryOverDays: half, noticeDays: z.string().regex(/^\d+$/, 'Enter a whole number.').refine((v) => Number(v) <= 180, 'Enter 180 or less.'), paid: z.boolean() });

function TypeForm({ record: r, open, onClose, onSaved }: FormProps<LeaveType>) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', description: r?.description ?? '', daysPerYear: r ? String(r.daysPerYear ?? '') : '', carryOverDays: String(r?.carryOverDays ?? 0), noticeDays: String(r?.noticeDays ?? 0), paid: r?.paid ?? true } });
  const c = form.control;
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit leave type' : 'Add leave type'} saveLabel={r ? 'Save changes' : 'Add leave type'} success={r ? 'Leave type saved' : 'Leave type added'} description={r ? 'Everyone’s balance is worked out again with the new rules.' : undefined}
      onSave={async (v) => { const n = (s: string) => Number(s.replace(',', '.')); const body = { ...v, description: v.description || null, daysPerYear: v.daysPerYear ? n(v.daysPerYear) : null, carryOverDays: v.daysPerYear ? n(v.carryOverDays) : 0, noticeDays: Number(v.noticeDays) }; await (r ? api.patch(`/leave-types/${r.id}`, body) : api.post('/leave-types', body)); onSaved(); }}
    >
      <TextField control={c} name="name" label="Name" required className="half" />
      <TextField control={c} name="code" label="Code" required className="half" />
      <TextField control={c} name="daysPerYear" label="Days a year" hint="Empty means no limit. New starters get a share." inputMode="decimal" className="half" />
      <TextField control={c} name="carryOverDays" label="Most days that move to next year" inputMode="decimal" className="half" />
      <TextField control={c} name="noticeDays" label="Days of notice needed" hint="HR can still record it later." inputMode="numeric" className="half" />
      <SwitchField control={c} name="paid" label="Paid leave" />
      <TextAreaField control={c} name="description" label="Notes for staff" rows={2} maxLength={300} />
    </FormDrawer>
  );
}

const holidaySchema = z.object({ day: z.string('Choose a date.').min(1, 'Choose a date.'), name: requiredText(80), branchId: optionalPick });

function HolidayForm({ year, onClose, onSaved }: { year: number; onClose: () => void; onSaved: () => void }) {
  const form = useForm({ resolver: zodResolver(holidaySchema), defaultValues: { day: '', name: '', branchId: null as Option | null } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Add a public holiday" saveLabel="Add holiday" success="Holiday added" description="Leave already booked over this day gets it back." onSave={async (v) => { await api.post('/leave/holidays', { day: v.day, name: v.name, branchId: v.branchId?.id ?? null }); onSaved(); }}>
      <DateField control={form.control} name="day" label="Date" required className="half" min={`${year}-01-01`} />
      <PickerField control={form.control} name="branchId" label="Branch" source={recordSource('branches')} placeholder="All branches" noneLabel="All branches" className="half" />
      <TextField control={form.control} name="name" label="Name" placeholder="Eid al-Fitr" required />
    </FormDrawer>
  );
}

function Holidays() {
  const client = useQueryClient();
  const [year, setYear] = useState(new Date().getFullYear());
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Holiday | null>(null);
  const { data, error, refetch } = useQuery({ queryKey: ['leave', 'holidays', String(year)], queryFn: () => api.get<Holiday[]>('/leave/holidays', { year }) });
  const refresh = () => { for (const k of ['leave', 'attendance']) void client.invalidateQueries({ queryKey: [k] }); };
  return (
    <Panel
      flush className="mt-5" title={`Public holidays in ${year}`} description="Eid and other announced holidays have to be added each year."
      action={<span className="flex gap-1.5"><Button size="icon-sm" aria-label="Year before" icon={<ChevronLeft />} onClick={() => setYear(year - 1)} /><Button size="icon-sm" aria-label="Year after" icon={<ChevronRight />} onClick={() => setYear(year + 1)} /><Button size="sm" icon={<Plus />} onClick={() => setAdding(true)}>Add holiday</Button></span>}
    >
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <Skeleton className="m-4 h-24" /> : !data.length ? <EmptyState title={`No holidays set for ${year}`} body="Add them so nobody is marked absent on a day off." /> : (
        <ul className="grid gap-x-8 px-4 md:grid-cols-2">
          {data.map((h) => (
            <li key={h.id} className="flex items-center gap-4 border-b border-line py-2.5">
              <span className="w-32 text-ink-soft tabular-nums">{format(parseISO(h.day), 'EEE d MMM')}</span><span className="font-medium">{h.name}</span>{h.branch && <span className="text-[13px] text-muted">{h.branch.name} only</span>}
              <Button size="sm" variant="ghost" className="ml-auto text-danger" aria-label={`Remove ${h.name}`} onClick={() => setRemoving(h)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      {adding && <HolidayForm year={year} onClose={() => setAdding(false)} onSaved={refresh} />}
      <ConfirmDialog open={!!removing} onOpenChange={() => setRemoving(null)} danger title={`Remove ${removing?.name}?`} body="It becomes a normal working day again, including in past attendance." confirmLabel="Remove" success="Holiday removed" onConfirm={() => api.delete(`/leave/holidays/${removing!.id}`).then(refresh)} />
    </Panel>
  );
}

export const LeaveTypesPage = () => (
  <RecordList<LeaveType> resource="leave-types" title="Leave types and holidays" description="How many days people get, and the days nobody works." noun={['leave type', 'leave types']} columns={COLUMNS} nameOf={(t) => t.name} defaultSort="name:asc" managePermission="leave.manage" Form={TypeForm} emptyBody="Add annual leave first, then the others your contracts mention." noExport>
    <Holidays />
  </RecordList>
);
