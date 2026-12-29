import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { DateField, PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { Drawer } from '@kore/ui/components/ui/overlay';
import type { Option } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { cn } from '@kore/ui/lib/cn';
import { chosenDay, optionalPick, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ManyField } from '@/components/shared/people-field';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, textOrNull, today } from '@/lib/values';
import { recordSource } from '@/services/record-sources';
import type { Ref } from '@/types/api';

interface Entry { id: string; kind: 'EVENT' | 'MEETING'; title: string; detail: string | null; place: string | null; startsAt: string; endsAt: string; branch: Ref | null; department: Ref | null; byName: string; mine: boolean; invited: boolean; coming: boolean | null; guests: { id: string; name: string; coming: boolean | null }[] }
interface Calendar { holidays: { id: string; day: string; name: string }[]; entries: Entry[] }
const time = (iso: string) => format(parseISO(iso), 'HH:mm');
const key = (d: Date) => format(d, 'yyyy-MM-dd');

const schema = z.object({ kind: z.enum(['EVENT', 'MEETING']), title: requiredText(150), day: chosenDay, from: z.string().min(1, 'Choose a time.'), until: z.string().min(1, 'Choose a time.'), place: optionalText(250), detail: optionalText(3000), branch: optionalPick, department: optionalPick, guests: z.array(z.object({ id: z.string(), name: z.string() })) })
  .refine((v) => v.until > v.from, { path: ['until'], message: 'Must be later than the start.' }).refine((v) => v.kind !== 'MEETING' || v.guests.length, { path: ['guests'], message: 'Invite at least one person.' });
function EntryForm({ day, onClose }: { day: string; onClose: () => void }) {
  const refresh = useRefresh();
  const events = useCan()('news.manage');
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { kind: 'MEETING' as Entry['kind'], title: '', day, from: '10:00', until: '11:00', place: '', detail: '', branch: null as Option | null, department: null as Option | null, guests: [] as Option[] } });
  const kind = useWatch({ control: form.control, name: 'kind' });
  return (
    <FormDrawer open onClose={onClose} form={form} title={kind === 'EVENT' ? 'Add an event' : 'Plan a meeting'} description="Everyone invited gets a notification." saveLabel="Add to calendar" success="Added to the calendar" fieldNames={{ startsAt: 'from', endsAt: 'until' }} onSave={(v) => api.post('/calendar', { kind: v.kind, title: v.title, startsAt: new Date(`${v.day}T${v.from}`).toISOString(), endsAt: new Date(`${v.day}T${v.until}`).toISOString(), place: textOrNull(v.place), detail: textOrNull(v.detail), branchId: v.kind === 'EVENT' ? idOf(v.branch) : null, departmentId: v.kind === 'EVENT' ? idOf(v.department) : null, guests: v.kind === 'MEETING' ? v.guests.map((g) => g.id) : [] }).then(refresh)}>
      {events && <SelectField control={form.control} name="kind" label="Kind" options={[{ value: 'MEETING', label: 'Meeting, for the people I choose' }, { value: 'EVENT', label: 'Event, for everyone or one team' }]} />}
      <TextField control={form.control} name="title" label="Name" required />
      <DateField control={form.control} name="day" label="Day" required />
      <TextField control={form.control} name="from" label="From" type="time" required className="half" />
      <TextField control={form.control} name="until" label="Until" type="time" required className="half" />
      <TextField control={form.control} name="place" label="Place or video link" />
      {kind === 'MEETING' ? <ManyField control={form.control} name="guests" label="Who’s invited" required /> : <><PickerField control={form.control} name="branch" label="Only for branch" source={recordSource('branches')} noneLabel="Everyone" placeholder="Everyone" className="half" /><PickerField control={form.control} name="department" label="Only for department" source={recordSource('departments')} noneLabel="Everyone" placeholder="Everyone" className="half" /></>}
      <TextAreaField control={form.control} name="detail" label="Details" />
    </FormDrawer>
  );
}

function EntryDrawer({ entry: e, onClose }: { entry: Entry; onClose: () => void }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState<boolean | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const answer = async (coming: boolean) => {
    setBusy(coming);
    try {
      await api.post(`/calendar/${e.id}/answer`, { coming });
      toast.success(coming ? 'You’re going' : 'You said you can’t go');
      refresh();
    } catch (x) {
      toast.error((x as Error).message);
    }
    setBusy(null);
  };
  return (
    <Drawer open onOpenChange={onClose} title={e.title} description={`${format(parseISO(e.startsAt), 'EEEE d MMMM')}, ${time(e.startsAt)} to ${time(e.endsAt)}`} footer={e.mine && <Button onClick={() => setCancelling(true)}>Cancel {e.kind === 'EVENT' ? 'event' : 'meeting'}</Button>}>
      <DetailList className="xl:grid-cols-1" items={[['Place', e.place], ['Added by', e.byName], ['For', e.kind === 'EVENT' ? [e.branch?.name, e.department?.name].filter(Boolean).join(', ') || 'Everyone' : 'People invited']]} />
      {e.detail && <p className="mt-4 whitespace-pre-line text-ink-soft">{e.detail}</p>}
      {e.invited && <div className="mt-5 flex items-center gap-2"><span className="mr-1">Are you going?</span><Button size="sm" variant={e.coming === true ? 'primary' : 'secondary'} loading={busy === true} onClick={() => void answer(true)}>Yes</Button><Button size="sm" variant={e.coming === false ? 'primary' : 'secondary'} loading={busy === false} onClick={() => void answer(false)}>No</Button></div>}
      {e.guests.length > 0 && <section className="mt-6"><h3 className="mb-1 font-medium">Invited</h3><ul className="divide-y divide-line border-y border-line">{e.guests.map((g) => <li key={g.id} className="flex justify-between gap-3 py-2">{g.name}<Badge tone={g.coming === null ? 'neutral' : g.coming ? 'success' : 'danger'}>{g.coming === null ? 'No answer' : g.coming ? 'Going' : 'Can’t go'}</Badge></li>)}</ul></section>}
      <ConfirmDialog open={cancelling} onOpenChange={setCancelling} title={`Cancel “${e.title}”?`} body="Everyone invited gets a notification." confirmLabel="Cancel it" danger success="Cancelled" onConfirm={async () => { await api.post(`/calendar/${e.id}/cancel`); refresh(); onClose(); }} />
    </Drawer>
  );
}

export function CalendarPage() {
  const list = useListState('');
  const picked = list.values.day ?? today();
  const month = startOfMonth(parseISO(list.values.month ? `${list.values.month}-01` : picked));
  const first = startOfWeek(month, { weekStartsOn: 1 });
  const weeks = Math.ceil((endOfMonth(month).getTime() - first.getTime()) / (7 * 86_400_000));
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i));
  const range = { from: key(days[0]), to: key(days[days.length - 1]) };
  const query = useQuery({ queryKey: ['calendar', range], queryFn: () => api.get<Calendar>('/calendar', range), placeholderData: keepPreviousData });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const entries = query.data?.entries ?? [];
  const on = (d: string) => entries.filter((e) => key(parseISO(e.startsAt)) === d).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const shown = entries.find((e) => e.id === open);
  const move = (n: number) => list.set({ month: format(addMonths(month, n), 'yyyy-MM'), day: null });
  const chosen = on(picked);
  return (
    <Page title="Calendar" description="Meetings you’re in, company events and public holidays." actions={<><div className="flex items-center gap-1"><Button size="icon" aria-label="Month before" icon={<ChevronLeft />} onClick={() => move(-1)} /><span className="w-36 text-center font-medium">{format(month, 'MMMM yyyy')}</span><Button size="icon" aria-label="Month after" icon={<ChevronRight />} onClick={() => move(1)} /></div><Button onClick={() => list.set({ month: null, day: null })}>Today</Button><Button variant="primary" icon={<Plus />} onClick={() => setAdding(picked)}>Add</Button></>}>
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : (
        <>
          <div className={cn('hidden overflow-hidden rounded-lg border border-line bg-surface md:block', query.isPending && 'animate-pulse')}>
            <div className="grid grid-cols-7 border-b border-line bg-sunken text-[13px] text-muted">{days.slice(0, 7).map((d) => <span key={key(d)} className="px-3 py-2">{format(d, 'EEE')}</span>)}</div>
            <div className="grid grid-cols-7">
              {days.map((d, i) => {
                const k = key(d);
                const list_ = on(k);
                const holiday = query.data?.holidays.find((h) => h.day === k);
                return (
                  <div key={k} className={cn('min-h-28 border-line p-1.5', i % 7 && 'border-l', i >= 7 && 'border-t', d.getMonth() !== month.getMonth() && 'bg-sunken/60', holiday && 'bg-gold-wash/60')}>
                    <button type="button" aria-label={`Add on ${format(d, 'd MMMM')}`} onClick={() => setAdding(k)} className={cn('grid size-6 place-items-center rounded-full text-[13px] tabular-nums hover:bg-ink/8', k === today() ? 'bg-brand font-medium text-white hover:bg-brand' : d.getMonth() !== month.getMonth() && 'text-muted')}>{format(d, 'd')}</button>
                    {holiday && <p className="mt-1 truncate px-1 text-xs text-warning" title={holiday.name}>{holiday.name}</p>}
                    <ul className="mt-1 space-y-0.5">{list_.slice(0, 3).map((e) => <li key={e.id}><button type="button" title={e.title} onClick={() => setOpen(e.id)} className={cn('w-full truncate rounded-sm px-1.5 py-0.5 text-left text-xs', e.kind === 'EVENT' ? 'bg-brand-wash text-brand hover:bg-brand/15' : 'bg-info-wash text-info hover:bg-info/15', e.coming === false && 'line-through opacity-70')}>{time(e.startsAt)} {e.title}</button></li>)}{list_.length > 3 && <li><button type="button" className="px-1.5 text-xs text-muted hover:underline" onClick={() => list.set({ day: k })}>{list_.length - 3} more</button></li>}</ul>
                  </div>
                );
              })}
            </div>
          </div>
          {/* On a phone, and for days with a lot on, the month as a list. */}
          <section className={cn('mt-5', !list.values.day && 'md:hidden')}>
            {list.values.day && <h2 className="mb-2 font-medium">{format(parseISO(picked), 'EEEE d MMMM')}</h2>}
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">{(list.values.day ? chosen : entries).map((e) => <li key={e.id}><button type="button" onClick={() => setOpen(e.id)} className="flex w-full gap-4 px-4 py-3 text-left hover:bg-sunken"><span className="w-28 text-muted">{!list.values.day && `${format(parseISO(e.startsAt), 'd MMM')}, `}{time(e.startsAt)}</span><span><span className="font-medium">{e.title}</span><span className="block text-[13px] text-muted">{e.place}</span></span></button></li>)}{(list.values.day ? chosen : entries).length === 0 && <li className="px-4 py-3 text-muted">Nothing planned.</li>}</ul>
          </section>
        </>
      )}
      {adding && <EntryForm day={adding} onClose={() => setAdding(null)} />}
      {shown && <EntryDrawer entry={shown} onClose={() => setOpen(null)} />}
    </Page>
  );
}
