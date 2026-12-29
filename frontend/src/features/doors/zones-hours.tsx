import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import type { Column } from '@kore/ui/components/data-display/data-table';
import { DayPicker } from '@kore/ui/components/forms/day-picker';
import { PickerField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import { Checkbox } from '@kore/ui/components/ui/controls';
import { Skeleton } from '@kore/ui/components/ui/display';
import { code, requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { useUiStore } from '@kore/ui/stores/ui-store';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { type Door, type Hours, windowText, type Zone } from './types';

const zoneSchema = z.object({ name: requiredText(80), code, branch: requiredPick, doorIds: z.array(z.string()) });

function ZoneForm({ record: r, open, onClose, onSaved }: FormProps<Zone>) {
  const form = useForm({ resolver: zodResolver(zoneSchema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', branch: r?.branch ?? null, doorIds: r?.doors.map((d) => d.id) ?? [] } });
  const branch = useWatch({ control: form.control, name: 'branch' });
  const doors = useQuery({ queryKey: ['doors', 'at', branch?.id], queryFn: () => api.get<PageOf<Door>>('/doors', { branchId: branch!.id, status: 'ACTIVE', pageSize: 100 }), enabled: !!branch }).data?.data;
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit zone' : 'Add zone'} saveLabel={r ? 'Save changes' : 'Add zone'} success={r ? 'Zone saved' : 'Zone added'} description={r ? 'Everyone with access to this zone gets the doors chosen here.' : undefined} fieldNames={{ branchId: 'branch' }}
      onSave={async ({ branch: b, doorIds, ...v }) => { const here = new Set(doors?.map((d) => d.id)); const body = { ...v, branchId: b?.id, doorIds: doorIds.filter((d) => here.has(d)) }; await (r ? api.patch(`/access-zones/${r.id}`, body) : api.post('/access-zones', body)); onSaved(); }}
    >
      <TextField control={form.control} name="name" label="Zone name" required />
      <TextField control={form.control} name="code" label="Code" required className="half" />
      <PickerField control={form.control} name="branch" label="Branch" source={recordSource('branches')} required className="half" />
      <Controller control={form.control} name="doorIds" render={({ field, fieldState }) => (
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Doors in this zone</legend>
          {!branch ? <p className="text-muted">Choose a branch first.</p> : !doors ? <Skeleton className="h-20" /> : !doors.length ? <p className="text-muted">{branch.name} has no doors yet.</p> : (
            <ul className="divide-y divide-line rounded-md border border-line">
              {doors.map((d) => <li key={d.id}><label className="flex cursor-pointer items-center gap-3 px-3 py-2.5"><Checkbox checked={field.value.includes(d.id)} onCheckedChange={(on) => field.onChange(on ? [...field.value, d.id] : field.value.filter((x) => x !== d.id))} /> {d.name}<span className="ml-auto text-[13px] text-muted">{d.location?.name}</span></label></li>)}
            </ul>
          )}
          {fieldState.error && <p role="alert" className="mt-1 text-[13px] text-danger">{fieldState.error.message}</p>}
        </fieldset>
      )} />
    </FormDrawer>
  );
}

const ZONE_COLUMNS: Column<Zone>[] = [
  { id: 'name', header: 'Zone', sort: 'name', cell: (r) => <span className="font-medium">{r.name}</span> },
  { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code },
  { id: 'branch', header: 'Branch', cell: (r) => r.branch.name },
  { id: 'doors', header: 'Doors', cell: (r) => r.doors.map((d) => d.name).join(', ') || <span className="text-warning">None yet</span> },
  { id: 'rules', header: 'Access rules', align: 'right', cell: (r) => String(r._count.rules) },
];
export function ZonesPage() {
  const branch = useUiStore((s) => s.branch);
  return <RecordList<Zone> resource="access-zones" title="Zones" description="Group doors that are always given out together, such as one floor." noun={['zone', 'zones']} columns={ZONE_COLUMNS} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="doors.manage" Form={ZoneForm} scope={branch ? { branchId: branch.id } : undefined} emptyBody="Add a zone to give people several doors at once." noExport />;
}

const time = z.string().regex(/^\d\d:\d\d$/, 'Choose a time.');
const hoursSchema = z.object({ name: requiredText(80), code, windows: z.array(z.object({ days: z.array(z.number()).min(1, 'Choose at least one day.'), from: time, to: time }).refine((w) => w.from !== w.to, { path: ['to'], message: 'Choose a different time from the start.' })).min(1) });

function HoursForm({ record: r, open, onClose, onSaved }: FormProps<Hours>) {
  const form = useForm({ resolver: zodResolver(hoursSchema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', windows: r?.windows ?? [{ days: [1, 2, 3, 4, 5], from: '07:00', to: '19:00' }] } });
  const c = form.control;
  const rows = useFieldArray({ control: c, name: 'windows' });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit door hours' : 'Add door hours'} saveLabel={r ? 'Save changes' : 'Add hours'} success={r ? 'Hours saved' : 'Hours added'} description={r && r._count.rules ? `Changes the times for everyone on these hours (${r._count.rules} rules).` : undefined}
      onSave={async (v) => { await (r ? api.patch(`/access-hours/${r.id}`, v) : api.post('/access-hours', v)); onSaved(); }}
    >
      <TextField control={c} name="name" label="Name" required className="half" />
      <TextField control={c} name="code" label="Code" required className="half" />
      {rows.fields.map((f, i) => (
        <div key={f.id} className="space-y-3 rounded-md border border-line p-3">
          <div className="flex items-center justify-between"><span className="font-medium">Time {i + 1}</span>{rows.fields.length > 1 && <Button variant="ghost" size="icon-sm" aria-label={`Remove time ${i + 1}`} icon={<X />} onClick={() => rows.remove(i)} />}</div>
          <Controller control={c} name={`windows.${i}.days`} render={({ field, fieldState }) => <DayPicker label="Days" value={field.value} onChange={field.onChange} error={fieldState.error?.message} />} />
          <div className="grid gap-4 sm:grid-cols-2"><TextField control={c} name={`windows.${i}.from`} label="From" type="time" required /><TextField control={c} name={`windows.${i}.to`} label="Until" type="time" hint="Earlier than the start means the next day." required /></div>
        </div>
      ))}
      {rows.fields.length < 10 && <Button size="sm" icon={<Plus />} onClick={() => rows.append({ days: [6, 7], from: '09:00', to: '14:00' })}>Add another time</Button>}
    </FormDrawer>
  );
}

const HOURS_COLUMNS: Column<Hours>[] = [
  { id: 'name', header: 'Name', sort: 'name', cell: (r) => <span className="font-medium">{r.name}</span> },
  { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code },
  { id: 'times', header: 'Times', cell: (r) => r.windows.map((w, i) => <span key={i} className="block">{windowText(w)}</span>) },
  { id: 'rules', header: 'Access rules', align: 'right', cell: (r) => String(r._count.rules) },
];
export const HoursPage = () => <RecordList<Hours> resource="access-hours" title="Door hours" description="When people may use a door. Choose one when giving access, or leave it at any time." noun={['set of hours', 'sets of hours']} columns={HOURS_COLUMNS} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="doors.manage" Form={HoursForm} emptyBody="Add your usual hours, such as working days from 07:00 to 19:00." noExport />;
