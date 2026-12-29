import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, PUNCHES } from '@kore/contracts';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { NativeSelect } from '@kore/ui/components/ui/input';
import { requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { clockTime, duration } from '@kore/ui/utils/format';
import { useCan } from '@/app/session';
import { DAY_STATUS, PUNCH_LABEL, Simulated } from '@/labels';
import { Search, Table } from '@/table';
import type { DayPerson, Employee } from '@/types';

const peopleHere = { key: 'employees', load: async (search: string) => (await api.get<Employee[]>('/employees', { search })).filter((e) => e.status === 'ACTIVE').map((e) => ({ id: e.id, name: e.name, detail: e.staffNumber })) };
const now = () => new Date().toTimeString().slice(0, 5);

function ByHand({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const form = useForm({ resolver: zodResolver(z.object({ person: requiredPick, punch: z.enum(PUNCHES), time: z.string().regex(/^\d\d:\d\d$/, 'Choose a time.'), note: requiredText(300) })), defaultValues: { person: null, punch: 'IN' as const, time: now(), note: '' } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title="Record by hand" description="For when someone forgot their card. Your name is kept with it." saveLabel="Record" success="Recorded" fieldNames={{ employeeId: 'person', at: 'time' }}
      onSave={async (v) => {
        const at = new Date();
        const [h, m] = v.time.split(':').map(Number);
        at.setHours(h, m, 0, 0);
        // The same minute counts as now, so it can't fall before something recorded seconds ago.
        await api.post('/attendance', { employeeId: (v.person as { id: string } | null)?.id, punch: v.punch, at: (v.time === now() ? new Date() : at).toISOString(), note: v.note });
        onSaved();
      }}
    >
      <PickerField control={form.control} name="person" label="Person" source={peopleHere} required />
      <SelectField control={form.control} name="punch" label="What happened" required className="half" options={PUNCHES.map((value) => ({ value, label: PUNCH_LABEL[value] }))} />
      <TextField control={form.control} name="time" label="Time today" type="time" required className="half" />
      <TextAreaField control={form.control} name="note" label="Reason" placeholder="Such as: left card at home" rows={2} required />
    </FormDrawer>
  );
}

export function AttendancePage() {
  const can = useCan();
  const client = useQueryClient();
  const [day, setDay] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('');
  const [adding, setAdding] = useState(false);
  const { data, error, refetch } = useQuery({ queryKey: ['attendance', 'day', day], queryFn: () => api.get<{ day: string; today: string; people: DayPerson[] }>('/attendance', { day }), refetchInterval: 60_000 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const today = data?.today;
  const shown = data?.day;
  const move = (n: number) => shown && setDay(addDays(shown, n) === today ? null : addDays(shown, n));
  const rows = data?.people.filter((p) => `${p.name} ${p.staffNumber} ${p.department ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()) && (!show || (show === 'here' ? p.inside : show === 'late' ? p.lateMinutes > 0 : p.status === show)));
  const none = <span className="text-muted">None</span>;
  return (
    <Page
      title="Attendance" description={shown && new Date(`${shown}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      actions={<><Button size="icon" aria-label="Day before" icon={<ChevronLeft />} onClick={() => move(-1)} /><Button disabled={!day} onClick={() => setDay(null)}>Today</Button><Button size="icon" aria-label="Day after" icon={<ChevronRight />} disabled={shown === today} onClick={() => move(1)} />{can('local.attendance') && <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Record by hand</Button>}</>}
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <Search value={search} onChange={setSearch} label="Search name, number or department" />
        <NativeSelect aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)} className="w-auto"><option value="">Everyone</option><option value="here">Here now</option><option value="late">Late</option><option value="EXPECTED">Not in yet</option><option value="ABSENT">Absent</option></NativeSelect>
      </div>
      <Table
        head={['Person', 'Department', 'Shift', 'In', 'Out', 'Worked', 'Late by', 'Overtime', 'Status']} rows={rows} empty={<EmptyState title={search || show ? 'Nobody matches' : 'Nobody works at this office yet'} body={search || show ? undefined : 'Add employees in Korè Enterprise and they appear here.'} />}
        row={(p) => (
          <tr key={p.id}>
            <td><span className="font-medium">{p.name}</span><span className="block text-[13px] text-muted">{p.staffNumber}</span></td><td>{p.department}</td><td>{p.shift ? `${p.shift.start} to ${p.shift.end}` : <span className="text-muted">No fixed hours</span>}</td>
            <td>{clockTime(p.firstIn) || none}</td><td>{clockTime(p.lastOut) || none}</td><td>{p.workedMinutes ? duration(p.workedMinutes) : none}</td><td>{p.lateMinutes ? <span className="text-warning">{duration(p.lateMinutes)}</span> : none}</td><td>{p.overtimeMinutes ? duration(p.overtimeMinutes) : none}</td>
            <td><span className="flex gap-1.5"><Badge tone={p.onBreak ? 'info' : DAY_STATUS[p.status].tone}>{p.onBreak ? 'On a break' : DAY_STATUS[p.status].label}</Badge>{p.simulated && <Simulated />}</span></td>
          </tr>
        )}
      />
      <ByHand key={String(adding)} open={adding} onClose={() => setAdding(false)} onSaved={() => void client.invalidateQueries({ queryKey: ['attendance'] })} />
    </Page>
  );
}
