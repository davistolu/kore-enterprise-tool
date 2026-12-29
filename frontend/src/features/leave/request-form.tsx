import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DateField, PickerField, SwitchField, TextAreaField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { optionalText, requiredPick } from '@kore/ui/lib/schemas';
import type { Option } from '@kore/ui/components/ui/picker';
import { api } from '@kore/ui/services/api';
import { useMe } from '@/hooks/use-session';
import { leavePeopleSource, recordSource } from '@/services/record-sources';
import { type Check, days } from './types';

const chosenDay = z.string('Choose a date.').min(1, 'Choose a date.');
const schema = z.object({ employeeId: requiredPick, typeId: requiredPick, from: chosenDay, to: chosenDay, halfDay: z.boolean(), reason: optionalText(300) }).refine((v) => v.to >= v.from, { path: ['to'], message: 'Choose the first day or later.' });

/** Shows what the request costs while it is being filled in, so nobody finds out only after sending it. */
export function LeaveForm({ open, onClose, onSaved, person }: { open: boolean; onClose: () => void; onSaved: () => void; person?: Option }) {
  const me = useMe();
  const others = me.permissions['leave.request'] !== 'OWN';
  const own = me.employee && { id: me.employee.id, name: `${me.firstName} ${me.lastName}` };
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { employeeId: person ?? own, typeId: null as Option | null, from: '', to: '', halfDay: false, reason: '' } });
  const [who, type, from, to, half] = useWatch({ control: form.control, name: ['employeeId', 'typeId', 'from', 'to', 'halfDay'] });
  const oneDay = !!from && from === to;
  const ask = { employeeId: who?.id, typeId: type?.id, from, to: to || from, halfDay: half && oneDay };
  const ready = open && !!who && !!type && !!from && ask.to >= from;
  const { data, error } = useQuery({ queryKey: ['leave', 'check', ask], queryFn: () => api.get<Check>('/leave/check', ask), enabled: ready, placeholderData: keepPreviousData, retry: false });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title="Ask for leave" saveLabel="Send request" success="Request sent"
      onSave={async (v) => { await api.post('/leave', { employeeId: v.employeeId!.id, typeId: v.typeId!.id, from: v.from, to: v.to, halfDay: v.halfDay && v.from === v.to, reason: v.reason || null }); onSaved(); }}
    >
      {others && !person && <PickerField control={form.control} name="employeeId" label="Who is it for?" source={leavePeopleSource} placeholder="Choose a person" required />}
      <PickerField control={form.control} name="typeId" label="Kind of leave" source={recordSource('leave-types')} placeholder="Choose the kind of leave" required />
      <DateField control={form.control} name="from" label="First day away" required className="half" />
      <DateField control={form.control} name="to" label="Last day away" required className="half" min={from || undefined} />
      {oneDay && <SwitchField control={form.control} name="halfDay" label="Half a day" hint="Counts as 0.5 of a day." />}
      <TextAreaField control={form.control} name="reason" label="Reason" hint="Seen by the people who approve it." rows={3} maxLength={300} />
      {ready && (error ? <p role="alert" className="text-danger">{error.message}</p> : data && (
        <div aria-live="polite" className="rounded-md bg-sunken px-4 py-3">
          <p className="font-medium">{days(data.days)} of leave</p>
          {data.balances.map((b) => <p key={b.year} className="text-ink-soft">{data.balances.length > 1 && `${b.year}: `}{days(b.before)} left now, {b.after < 0 ? `${days(-b.after)} too many` : `${days(b.after)} left after this`}</p>)}
          {data.holidays.length > 0 && <p className="text-[13px] text-muted">Not counted: {data.holidays.map((h) => `${h.name} (${format(parseISO(h.day), 'd MMM')})`).join(', ')}</p>}
          {data.problem && <p role="alert" className="mt-1.5 text-danger">{data.problem.message}</p>}
        </div>
      ))}
    </FormDrawer>
  );
}
