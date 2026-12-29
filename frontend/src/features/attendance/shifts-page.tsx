import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import type { Column } from '@kore/ui/components/data-display/data-table';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { dayList, DayPicker } from '@kore/ui/components/forms/day-picker';
import { TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import { Panel, Skeleton } from '@kore/ui/components/ui/display';
import { code, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { duration } from '@kore/ui/utils/format';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import type { RecordStatus } from '@/types/api';

interface Shift { id: string; name: string; code: string; start: string; end: string; breakMinutes: number; days: number[]; lateAfterMinutes: number; earlyBeforeMinutes: number; overtimeAfterMinutes: number; status: RecordStatus; _count: { employees: number } }
interface Rules { branchId: string; branch: string; repeatTapSeconds: number; forgottenAfterHours: number }

const COLUMNS: Column<Shift>[] = [
  { id: 'name', header: 'Shift', sort: 'name', cell: (s) => <span className="font-medium">{s.name}</span> },
  { id: 'code', header: 'Code', sort: 'code', cell: (s) => s.code },
  { id: 'hours', header: 'Hours', sort: 'start', cell: (s) => `${s.start} to ${s.end}${s.end <= s.start ? ' the next day' : ''}` },
  { id: 'days', header: 'Days', cell: (s) => dayList(s.days) },
  { id: 'break', header: 'Break', cell: (s) => (s.breakMinutes ? duration(s.breakMinutes) : 'None') },
  { id: 'late', header: 'Late after', cell: (s) => duration(s.lateAfterMinutes) },
  { id: 'overtime', header: 'Overtime after', cell: (s) => duration(s.overtimeAfterMinutes) },
  { id: 'people', header: 'People', align: 'right', cell: (s) => s._count.employees || '0' },
];

const time = z.string().regex(/^\d\d:\d\d$/, 'Choose a time.');
const whole = (min: number, max: number) => z.string().regex(/^\d+$/, 'Enter a whole number.').refine((v) => Number(v) >= min && Number(v) <= max, `Enter ${min} to ${max}.`);
const minutes = whole(0, 240);
const schema = z.object({ name: requiredText(80), code, start: time, end: time, breakMinutes: minutes, days: z.array(z.number()).min(1, 'Choose at least one day.'), lateAfterMinutes: minutes, earlyBeforeMinutes: minutes, overtimeAfterMinutes: minutes }).refine((v) => v.start !== v.end, { path: ['end'], message: 'Choose a different time from the start.' });

function ShiftForm({ record: r, open, onClose, onSaved }: FormProps<Shift>) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', start: r?.start ?? '08:00', end: r?.end ?? '17:00', breakMinutes: String(r?.breakMinutes ?? 60), days: r?.days ?? [1, 2, 3, 4, 5], lateAfterMinutes: String(r?.lateAfterMinutes ?? 10), earlyBeforeMinutes: String(r?.earlyBeforeMinutes ?? 10), overtimeAfterMinutes: String(r?.overtimeAfterMinutes ?? 30) } });
  const c = form.control;
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit shift' : 'Add shift'} saveLabel={r ? 'Save changes' : 'Add shift'} success={r ? 'Shift saved' : 'Shift added'} description={r ? 'Totals for past days are worked out again with the new hours.' : undefined}
      onSave={async (v) => { const body = { ...v, breakMinutes: Number(v.breakMinutes), lateAfterMinutes: Number(v.lateAfterMinutes), earlyBeforeMinutes: Number(v.earlyBeforeMinutes), overtimeAfterMinutes: Number(v.overtimeAfterMinutes) }; await (r ? api.patch(`/shifts/${r.id}`, body) : api.post('/shifts', body)); onSaved(); }}
    >
      <TextField control={c} name="name" label="Shift name" required className="half" />
      <TextField control={c} name="code" label="Code" required className="half" />
      <TextField control={c} name="start" label="Starts" type="time" required className="half" />
      <TextField control={c} name="end" label="Ends" type="time" hint="Earlier than the start means the next day." required className="half" />
      <Controller control={c} name="days" render={({ field, fieldState }) => <DayPicker label="Working days" value={field.value} onChange={field.onChange} error={fieldState.error?.message} />} />
      <TextField control={c} name="breakMinutes" label="Break (minutes)" inputMode="numeric" className="half" hint="Taken off when no break was recorded." />
      <TextField control={c} name="lateAfterMinutes" label="Late after (minutes)" inputMode="numeric" className="half" />
      <TextField control={c} name="earlyBeforeMinutes" label="Leaving early, more than (minutes)" inputMode="numeric" className="half" />
      <TextField control={c} name="overtimeAfterMinutes" label="Overtime counts after (minutes)" inputMode="numeric" className="half" />
    </FormDrawer>
  );
}

const rulesSchema = z.object({ repeatTapSeconds: whole(5, 900), forgottenAfterHours: whole(8, 24) });

function RulesForm({ rules: r, onClose, onSaved }: { rules: Rules; onClose: () => void; onSaved: () => void }) {
  const form = useForm({ resolver: zodResolver(rulesSchema), defaultValues: { repeatTapSeconds: String(r.repeatTapSeconds), forgottenAfterHours: String(r.forgottenAfterHours) } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={`Card reader rules: ${r.branch}`} saveLabel="Save changes" success="Rules saved" onSave={async (v) => { await api.put(`/attendance/rules/${r.branchId}`, { repeatTapSeconds: Number(v.repeatTapSeconds), forgottenAfterHours: Number(v.forgottenAfterHours) }); onSaved(); }}>
      <TextField control={form.control} name="repeatTapSeconds" label="Ignore a second tap for (seconds)" hint="Stops one person tapping twice from being checked straight out again." inputMode="numeric" required />
      <TextField control={form.control} name="forgottenAfterHours" label="Forgotten check-out after (hours)" hint="After this long, the next tap counts as a new day." inputMode="numeric" required />
    </FormDrawer>
  );
}

function ReaderRules() {
  const client = useQueryClient();
  const [editing, setEditing] = useState<Rules | null>(null);
  const { data, error, refetch } = useQuery({ queryKey: ['attendance', 'rules'], queryFn: () => api.get<Rules[]>('/attendance/rules') });
  return (
    <Panel title="Card reader rules" description="Set for each branch." className="mt-5" flush>
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
        <ul className="divide-y divide-line">
          {!data && <li className="p-4"><Skeleton className="h-5 w-80" /></li>}
          {data?.map((r) => (
            <li key={r.branchId} className="flex flex-wrap items-center gap-x-8 gap-y-1 px-4 py-2.5">
              <span className="w-52 font-medium">{r.branch}</span>
              <span className="text-ink-soft">Second tap ignored for {r.repeatTapSeconds} seconds</span>
              <span className="text-ink-soft">Forgotten check-out after {r.forgottenAfterHours} hours</span>
              <Button size="sm" variant="ghost" className="ml-auto" icon={<Pencil />} aria-label={`Edit the rules for ${r.branch}`} onClick={() => setEditing(r)}>Edit</Button>
            </li>
          ))}
        </ul>
      )}
      {editing && <RulesForm rules={editing} onClose={() => setEditing(null)} onSaved={() => void client.invalidateQueries({ queryKey: ['attendance'] })} />}
    </Panel>
  );
}

export const ShiftsPage = () => (
  <RecordList<Shift> resource="shifts" title="Shifts and rules" description="Working hours decide who is late, absent or doing overtime." noun={['shift', 'shifts']} columns={COLUMNS} nameOf={(s) => s.name} defaultSort="name:asc" managePermission="attendance.manage" Form={ShiftForm} emptyBody="Add your working hours, then choose a shift on each employee’s record." noExport>
    <ReaderRules />
  </RecordList>
);
