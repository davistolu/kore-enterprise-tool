import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { DateField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { type Option, Picker } from '@kore/ui/components/ui/picker';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { chosenDay, optionalText, requiredText, wholeNumber } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { day, fullName } from '@kore/ui/utils/format';
import { None, TitleCell } from '@/components/shared/cells';
import { ManyField } from '@/components/shared/people-field';
import { RecordView } from '@/components/shared/record-view';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { labels, textOrNull } from '@/lib/values';
import { colleagueSource, recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { type Cycle, ratingText, RATINGS, type Review, REVIEW_STATUS, type ReviewRecord } from './types';

export const REVIEW_COLUMNS: Column<Review>[] = [
  { id: 'employee', header: 'Employee', cell: (r) => <TitleCell to={`/appraisals/${r.id}`} title={fullName(r.employee)} detail={[r.employee.position, r.employee.department].filter(Boolean).join(', ')} /> },
  { id: 'cycle', header: 'Round', cell: (r) => r.cycle.name },
  { id: 'reviewer', header: 'Reviewer', cell: (r) => (r.reviewer ? r.reviewer.name : <None>Nobody yet</None>) },
  { id: 'due', header: 'Due', cell: (r) => day(r.cycle.dueOn) },
  { id: 'rating', header: 'Rating', cell: (r) => ratingText(r.rating) ?? <None>Not yet</None> },
  { id: 'status', header: 'Status', cell: (r) => <Badge tone={REVIEW_STATUS[r.status].tone}>{REVIEW_STATUS[r.status].label}</Badge> },
];

const round = z.object({ name: requiredText(80), from: chosenDay, to: chosenDay, dueOn: chosenDay, departments: z.array(z.object({ id: z.string(), name: z.string() })) }).refine((v) => !v.from || !v.to || v.to >= v.from, { path: ['to'], message: 'Must be after the first day.' });
function RoundForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(round), defaultValues: { name: '', from: '', to: '', dueOn: '', departments: [] as Option[] } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title="Start an appraisal round" description="Everyone in it gets a notification to write about their own work. Their manager answers next." saveLabel="Start round" success="Round started" onSave={(x) => api.post('/reviews/cycles', { name: x.name, from: x.from, to: x.to, dueOn: x.dueOn, departmentIds: x.departments.map((d) => d.id) }).then(refresh)}>
      <TextField control={form.control} name="name" label="Name" placeholder="2027 first half" required />
      <DateField control={form.control} name="from" label="Looks at work from" required className="half" />
      <DateField control={form.control} name="to" label="Until" required className="half" />
      <DateField control={form.control} name="dueOn" label="Finish by" required />
      <ManyField control={form.control} name="departments" label="Departments" hint="Leave empty for everyone." source={recordSource('departments')} placeholder="Add a department" />
    </FormDrawer>
  );
}

function Rounds() {
  const refresh = useRefresh();
  const { data } = useQuery({ queryKey: ['reviews', 'cycles'], queryFn: () => api.get<Cycle[]>('/reviews/cycles') });
  const [ending, setEnding] = useState<Cycle | null>(null);
  const open = data?.filter((c) => c.status === 'ACTIVE');
  if (!open?.length) return null;
  return (
    <ul className="mb-5 divide-y divide-line rounded-lg border border-line bg-surface">
      {open.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <div className="min-w-48"><p className="font-medium">{c.name}</p><p className="text-[13px] text-muted">Finish by {day(c.dueOn)}</p></div>
          <div className="flex min-w-48 flex-1 items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/8" role="progressbar" aria-label={`${c.name} finished`} aria-valuemin={0} aria-valuemax={c.total} aria-valuenow={c.done}><div className="h-full rounded-full bg-brand" style={{ width: `${c.total ? (c.done / c.total) * 100 : 0}%` }} /></div>
            <span className="text-[13px] whitespace-nowrap text-muted tabular-nums">{c.done} of {c.total} finished</span>
          </div>
          <Button size="sm" onClick={() => setEnding(c)}>End round</Button>
        </li>
      ))}
      <ConfirmDialog open={!!ending} onOpenChange={() => setEnding(null)} title={`End “${ending?.name}”?`} body="Appraisals that aren’t finished stay as they are and can’t be filled in any more." confirmLabel="End round" danger success="Round ended" onConfirm={() => api.post(`/reviews/cycles/${ending!.id}/end`).then(refresh)} />
    </ul>
  );
}

export function AppraisalsPage() {
  const go = useNavigate();
  const can = useCan();
  const list = useListState('');
  const mine = list.values.show === 'mine';
  const params = { mine: mine || undefined, status: list.values.status, cycleId: list.values.round, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['reviews', params], queryFn: () => api.get<PageOf<Review>>('/reviews', params), placeholderData: keepPreviousData });
  const cycles = useQuery({ queryKey: ['reviews', 'cycles'], queryFn: () => api.get<Cycle[]>('/reviews/cycles') }).data ?? [];
  const manage = can('reviews.manage');
  const start = manage && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Start a round</Button>;
  return (
    <Page title="Appraisals" description="Each person writes about their own work, their manager answers, and both can read the result." actions={start}>
      {manage && <Rounds />}
      <DataTable
        name="appraisals" columns={REVIEW_COLUMNS} query={query} list={list} noun={['appraisal', 'appraisals']} searchPlaceholder="Search name" filterKeys={['status', 'round', 'show']} onRowClick={(r) => void go(`/appraisals/${r.id}`)}
        filters={
          <>
            <Button aria-pressed={mine} variant={mine ? 'primary' : 'secondary'} onClick={() => list.set({ show: mine ? null : 'mine' })}>Waiting for me</Button>
            <FilterSelect label="Round" value={list.values.round} onChange={(r) => list.set({ round: r })} options={cycles.map((c) => ({ value: c.id, label: c.name }))} />
            <FilterSelect label="Status" value={list.values.status} onChange={(status) => list.set({ status })} options={labels(REVIEW_STATUS)} />
          </>
        }
        empty={{ title: 'No appraisals yet', body: manage ? 'Start a round to ask people about their work.' : 'Yours appears here when a round starts.', action: start }}
      />
      <RoundForm key={`round-${list.values.new}`} open={list.values.new === '1' && manage} onClose={() => list.set({ new: null })} />
    </Page>
  );
}

const RATING_OPTIONS = Object.entries(RATINGS).reverse().map(([value, l]) => ({ value, label: `${value}, ${l.toLowerCase()}` }));
const mine = z.object({ text: requiredText(5000), rating: z.string().min(1, 'Choose a rating.'), goals: z.array(z.object({ text: requiredText(300), progress: wholeNumber(0, 100) })) });

/** Saves a draft from whatever is filled in, or sends it once it's complete. */
function WriteForm({ r }: { r: ReviewRecord }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const form = useForm({ resolver: zodResolver(mine), defaultValues: { text: r.selfText ?? '', rating: r.selfRating ? String(r.selfRating) : '', goals: r.goals.map((g) => ({ text: g.text, progress: String(g.progress) })) } });
  const goals = useFieldArray({ control: form.control, name: 'goals' });
  const save = (send: boolean) => form.handleSubmit(async (v) => {
    setBusy(send ? 'send' : 'draft');
    try {
      await api.put(`/reviews/${r.id}/self`, { text: v.text, rating: Number(v.rating), goals: v.goals.map((g) => ({ text: g.text, progress: Number(g.progress) })), send });
      toast.success(send ? 'Sent to your reviewer' : 'Draft saved');
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  })();
  return (
    <Panel title="Your part" description="Your reviewer reads this before they answer. You can save it and finish later.">
      <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void save(true); }}>
        <TextAreaField control={form.control} name="text" label="How has your work gone?" hint="What you’re proud of, what was hard, and what would help you." rows={8} required />
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium">Goals you worked on</legend>
          <ul className="space-y-2">{goals.fields.map((g, i) => <li key={g.id} className="flex items-start gap-2"><TextField control={form.control} name={`goals.${i}.text`} label="Goal" className="flex-1" /><TextField control={form.control} name={`goals.${i}.progress`} label="Done, %" inputMode="numeric" className="w-24" /><Button variant="ghost" size="icon" className="mt-6" aria-label={`Remove goal ${i + 1}`} icon={<Trash2 />} onClick={() => goals.remove(i)} /></li>)}</ul>
          {goals.fields.length < 20 && <Button size="sm" icon={<Plus />} className="mt-2" onClick={() => goals.append({ text: '', progress: '0' })}>Add a goal</Button>}
        </fieldset>
        <SelectField control={form.control} name="rating" label="How would you rate yourself?" placeholder="Choose" options={RATING_OPTIONS} required className="max-w-xs" />
        <div className="flex gap-2"><Button type="submit" variant="primary" loading={busy === 'send'}>Send to reviewer</Button><Button loading={busy === 'draft'} onClick={() => void save(false)}>Save draft</Button></div>
      </form>
    </Panel>
  );
}

const answer = z.object({ text: requiredText(5000), rating: z.string().min(1, 'Choose a rating.'), nextSteps: optionalText(3000) });
function AnswerForm({ r }: { r: ReviewRecord }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const form = useForm({ resolver: zodResolver(answer), defaultValues: { text: r.text ?? '', rating: r.rating ? String(r.rating) : '', nextSteps: r.nextSteps ?? '' } });
  const save = (send: boolean) => form.handleSubmit(async (v) => {
    setBusy(send ? 'send' : 'draft');
    try {
      await api.put(`/reviews/${r.id}/answer`, { text: v.text, rating: Number(v.rating), nextSteps: textOrNull(v.nextSteps), send });
      toast.success(send ? `Shared with ${r.employee.firstName}` : 'Draft saved');
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  })();
  return (
    <Panel title="Your answer" description={`${r.employee.firstName} can’t see this until you share it.`}>
      <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void save(true); }}>
        <TextAreaField control={form.control} name="text" label={`How has ${r.employee.firstName}’s work been?`} rows={8} required />
        <TextAreaField control={form.control} name="nextSteps" label="Next steps" hint="Goals, training or support for the next months." rows={4} />
        <SelectField control={form.control} name="rating" label="Rating" placeholder="Choose" options={RATING_OPTIONS} required className="max-w-xs" />
        <div className="flex gap-2"><Button type="submit" variant="primary" loading={busy === 'send'}>Share with {r.employee.firstName}</Button><Button loading={busy === 'draft'} onClick={() => void save(false)}>Save draft</Button></div>
      </form>
    </Panel>
  );
}

const Words = ({ children }: { children: string }) => <p className="max-w-prose whitespace-pre-line text-ink-soft">{children}</p>;

export function AppraisalPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['reviews', id], queryFn: () => api.get<ReviewRecord>(`/reviews/${id}`) });
  const [confirming, setConfirming] = useState(false);
  const [changing, setChanging] = useState(false);
  const [reviewer, setReviewer] = useState<Option | null>(null);
  const change = async () => {
    try {
      await api.post(`/reviews/${id}/reviewer`, { userId: reviewer!.id });
      toast.success('Reviewer changed');
      setChanging(false);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <RecordView query={query}>
      {(r) => (
        <Page title={`${fullName(r.employee)}: ${r.cycle.name}`} description={[r.employee.position, r.employee.department].filter(Boolean).join(', ')} meta={<Badge tone={REVIEW_STATUS[r.status].tone}>{REVIEW_STATUS[r.status].label}</Badge>} actions={<>{can('reviews.manage') && r.cycle.open && (r.status === 'EMPLOYEE' || r.status === 'REVIEWER') && <Button onClick={() => setChanging(true)}>Change reviewer</Button>}{r.turn === 'CONFIRM' && <Button variant="primary" onClick={() => setConfirming(true)}>I’ve read this</Button>}</>}>
          <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
            <div className="space-y-5">
              {r.turn === 'WRITE' ? <WriteForm key={r.id} r={r} /> : (
                <Panel title={`What ${r.employee.firstName} wrote`}>
                  {r.selfText ? (
                    <div className="space-y-4">
                      <Words>{r.selfText}</Words>
                      {r.goals.length > 0 && <ul className="divide-y divide-line border-y border-line">{r.goals.map((g, i) => <li key={i} className="flex justify-between gap-4 py-2"><span>{g.text}</span><span className="text-muted tabular-nums">{g.progress}% done</span></li>)}</ul>}
                      <p>Own rating: <span className="font-medium">{ratingText(r.selfRating)}</span></p>
                    </div>
                  ) : <p className="text-muted">Nothing sent yet.</p>}
                </Panel>
              )}
              {r.turn === 'ANSWER' ? <AnswerForm key={r.id} r={r} /> : r.text && <Panel title={`What ${r.reviewer ? r.reviewer.name : 'the reviewer'} wrote`}><Words>{r.text}</Words>{r.nextSteps && <><h3 className="mt-4 mb-1 font-medium">Next steps</h3><Words>{r.nextSteps}</Words></>}</Panel>}
              {r.reply && <Panel title={`${r.employee.firstName}’s reply`}><Words>{r.reply}</Words></Panel>}
            </div>
            <Panel title="Summary"><DetailList className="xl:grid-cols-1" items={[['Rating', ratingText(r.rating)], ['Reviewer', r.reviewer && r.reviewer.name], ['Finish by', day(r.cycle.dueOn)], ['Shared', r.sharedAt && day(r.sharedAt)], ['Finished', r.finishedAt && day(r.finishedAt)]]} /></Panel>
          </div>
          <Dialog open={confirming} onOpenChange={setConfirming} title="Finish this appraisal" description="Confirms that you read it. You can add a reply, and it can’t be changed afterwards."><ConfirmReply id={id} onDone={() => { setConfirming(false); refresh(); }} /></Dialog>
          <Dialog open={changing} onOpenChange={setChanging} title="Change reviewer" description="They get a notification that this appraisal is now theirs." footer={<><Button onClick={() => setChanging(false)}>Cancel</Button><Button variant="primary" disabled={!reviewer} onClick={() => void change()}>Change reviewer</Button></>}>
            <label htmlFor="reviewer" className="mb-1.5 block text-[13px] font-medium">New reviewer</label><Picker id="reviewer" value={reviewer} onChange={setReviewer} source={colleagueSource} placeholder="Choose a person" />
          </Dialog>
        </Page>
      )}
    </RecordView>
  );
}

function ConfirmReply({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const form = useForm({ resolver: zodResolver(z.object({ reply: optionalText(2000) })), defaultValues: { reply: '' } });
  return (
    <form noValidate className="space-y-4" onSubmit={(e) => void form.handleSubmit(async (v) => {
      setBusy(true);
      try {
        await api.post(`/reviews/${id}/confirm`, { reply: textOrNull(v.reply) });
        toast.success('Appraisal finished');
        onDone();
      } catch (x) {
        toast.error((x as Error).message);
      }
      setBusy(false);
    })(e)}>
      <TextAreaField control={form.control} name="reply" label="Reply" hint="Optional." rows={4} />
      <Button type="submit" variant="primary" loading={busy}>Confirm I’ve read it</Button>
    </form>
  );
}
