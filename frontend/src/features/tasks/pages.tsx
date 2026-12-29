import { type ReactNode, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState } from '@kore/ui/components/feedback/states';
import { DateField, PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Checkbox } from '@kore/ui/components/ui/controls';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { Textarea } from '@kore/ui/components/ui/input';
import type { Option } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { cn } from '@kore/ui/lib/cn';
import { optionalDay, optionalPick, optionalText, requiredPick, requiredText, wholeNumber } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ago, day, plural } from '@kore/ui/utils/format';
import { Attachments } from '@/components/shared/attachments';
import { None, TitleCell } from '@/components/shared/cells';
import { PanelView, RecordView } from '@/components/shared/record-view';
import { useOpenNew } from '@/hooks/use-open-new';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan, useMe } from '@/hooks/use-session';
import { idOf, labels, optionOf, textOrNull, today } from '@/lib/values';
import { EVERY } from '@/lib/words';
import { colleagueSource, recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { type Checklist, PRIORITIES, type Task, TASK_KINDS, TASK_STATUS, type TaskRecord } from './types';

const COLUMNS: Column<Task>[] = [
  { id: 'title', header: 'Task', cell: (t) => <TitleCell to={`/tasks/${t.id}`} title={t.title} detail={[t.number, TASK_KINDS[t.kind as keyof typeof TASK_KINDS].toLowerCase(), t.steps > 0 && `${t.stepsDone} of ${t.steps} steps done`].filter(Boolean).join(', ')} /> },
  { id: 'priority', header: 'Priority', cell: (t) => <Badge tone={PRIORITIES[t.priority].tone}>{PRIORITIES[t.priority].label}</Badge> },
  { id: 'assignee', header: 'Who', cell: (t) => t.assignee?.name ?? <None>Nobody yet</None> },
  { id: 'department', header: 'Department', cell: (t) => t.department.name },
  { id: 'due', header: 'Due', cell: (t) => (t.dueOn ? <span className={t.overdue ? 'font-medium text-danger' : ''}>{day(t.dueOn)}{t.overdue && ', late'}</span> : <None>No date</None>) },
  { id: 'comments', header: 'Comments', align: 'right', cell: (t) => (t.comments ? <span className="inline-flex items-center gap-1 text-muted"><MessageSquare className="size-3.5" /> {t.comments}</span> : <span />) },
  { id: 'status', header: 'Status', cell: (t) => <Badge tone={TASK_STATUS[t.status].tone}>{TASK_STATUS[t.status].label}</Badge> },
];

const schema = z.object({ kind: z.string(), title: requiredText(150), detail: optionalText(4000), priority: z.string(), department: requiredPick, assignee: optionalPick, asset: optionalPick, dueOn: optionalDay });
function TaskForm({ record: t, asset, onClose, onAdded }: { record: TaskRecord | null; asset?: Option; onClose: () => void; onAdded?: (id: string) => void }) {
  const refresh = useRefresh();
  const me = useMe();
  const can = useCan();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { kind: t?.kind ?? 'TASK', title: t?.title ?? '', detail: t?.detail ?? '', priority: t?.priority ?? 'NORMAL', department: optionOf(t?.department ?? me.department), assignee: optionOf(t?.assignee), asset: t?.asset ? { id: t.asset.id, name: t.asset.name } : asset ?? null, dueOn: t?.dueOn ?? '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={t ? 'Edit task' : 'Add a task'} saveLabel="Save task" success="Task saved" fieldNames={{ departmentId: 'department', assigneeId: 'assignee', assetId: 'asset' }} onSave={async (v) => { const body = { kind: v.kind, title: v.title, detail: textOrNull(v.detail), priority: v.priority, departmentId: idOf(v.department), assigneeId: idOf(v.assignee), assetId: idOf(v.asset), dueOn: v.dueOn || null }; if (t) await api.patch(`/tasks/${t.id}`, body); else onAdded?.((await api.post<{ id: string }>('/tasks', body)).id); refresh(); }}>
      <SelectField control={form.control} name="kind" label="Kind" options={labels(TASK_KINDS)} className="half" />
      <SelectField control={form.control} name="priority" label="Priority" options={labels(PRIORITIES)} className="half" />
      <TextField control={form.control} name="title" label="What needs doing" required />
      <TextAreaField control={form.control} name="detail" label="Details" rows={4} />
      <PickerField control={form.control} name="department" label="Department that does it" source={recordSource('departments')} required className="half" />
      <PickerField control={form.control} name="assignee" label="Person" source={colleagueSource} noneLabel="Nobody yet" placeholder="Nobody yet" className="half" />
      <DateField control={form.control} name="dueOn" label="Due" min={t ? undefined : today()} className="half" />
      {can('assets.view') && <PickerField control={form.control} name="asset" label="About this asset" source={recordSource('assets', { status: undefined })} noneLabel="None" className="half" />}
    </FormDrawer>
  );
}

const VIEWS = [['mine', 'Mine'], ['open', 'Not finished'], ['late', 'Late'], ['all', 'All']] as const;
export function TasksPage() {
  const go = useNavigate();
  const openNew = useOpenNew();
  const can = useCan();
  const list = useListState('');
  const view = list.values.show ?? 'mine';
  const params = { mine: view === 'mine' || undefined, open: view === 'mine' || view === 'open' || undefined, overdue: view === 'late' || undefined, kind: list.values.kind, priority: list.values.priority, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['tasks', params], queryFn: () => api.get<PageOf<Task>>('/tasks', params), placeholderData: keepPreviousData });
  const add = can('tasks.create') && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Add task</Button>;
  return (
    <Page title="Tasks" description="Work to do, requests to other departments, repairs and incidents." actions={<>{can('tasks.manage') && <Button onClick={() => void go('/tasks/checklists')}>Checklists</Button>}{add}</>}>
      <DataTable
        name="tasks" columns={COLUMNS} query={query} list={list} noun={['task', 'tasks']} searchPlaceholder="Search title or number" filterKeys={['kind', 'priority']} onRowClick={(t) => void go(`/tasks/${t.id}`)}
        filters={
          <>
            <div className="flex rounded-md border border-line-strong bg-surface p-0.5" role="group" aria-label="Which tasks">{VIEWS.map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => list.set({ show: k === 'mine' ? null : k })} className="h-7.5 rounded-sm px-3 text-[13px] font-medium text-ink-soft aria-pressed:bg-brand aria-pressed:text-white">{l}</button>)}</div>
            <FilterSelect label="Kind" value={list.values.kind} onChange={(kind) => list.set({ kind })} options={labels(TASK_KINDS)} />
            <FilterSelect label="Priority" value={list.values.priority} onChange={(priority) => list.set({ priority })} options={labels(PRIORITIES)} />
          </>
        }
        empty={view === 'mine' ? { title: 'Nothing for you to do', body: 'Tasks given to you appear here.', action: add } : view === 'late' ? { title: 'Nothing is late', body: 'Every task with a date is on time.' } : { title: 'No tasks yet', body: 'Add one and give it to a person or department.', action: add }}
      />
      {list.values.new === '1' && <TaskForm record={null} onClose={() => list.set({ new: null })} onAdded={(id) => openNew(`/tasks/${id}`)} />}
    </Page>
  );
}

export function TaskPage() {
  const { id = '' } = useParams();
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['tasks', id], queryFn: () => api.get<TaskRecord>(`/tasks/${id}`) });
  const [open, setOpen] = useState<'edit' | 'cancel' | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (name: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    try {
      await work();
      if (done) toast.success(done);
      if (name === 'comment') setText('');
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };
  const to = (status: Task['status'], done: string) => void act(status, () => api.post(`/tasks/${id}/status`, { to: status, note: null }), done);
  return (
    <RecordView query={query}>
      {(t) => {
        const over = t.status === 'DONE' || t.status === 'CANCELLED';
        return (
          <Page
            title={t.title} description={`${t.number}, added by ${t.createdBy} ${ago(t.createdAt)}`} meta={<><Badge tone={TASK_STATUS[t.status].tone}>{TASK_STATUS[t.status].label}</Badge>{t.overdue && <Badge tone="danger">Late</Badge>}</>}
            actions={<>{t.canCancel && !over && <Button onClick={() => setOpen('cancel')}>Cancel task</Button>}{t.canManage && !over && <Button icon={<Pencil />} onClick={() => setOpen('edit')}>Edit</Button>}{t.canWork && t.status === 'TO_DO' && <Button loading={busy === 'DOING'} onClick={() => to('DOING', 'Started')}>Start</Button>}{t.canWork && !over && <Button variant="primary" loading={busy === 'DONE'} onClick={() => to('DONE', 'Task finished')}>Mark as done</Button>}{t.canWork && t.status === 'DONE' && <Button loading={busy === 'TO_DO'} onClick={() => to('TO_DO', 'Opened again')}>Open again</Button>}</>}
          >
            <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
              <div className="space-y-5">
                {t.detail && <Panel title="Details"><p className="max-w-prose whitespace-pre-line">{t.detail}</p></Panel>}
                {t.checks.length > 0 && (
                  <Panel title="Steps" action={<span className="text-[13px] text-muted">{t.checks.filter((c) => c.doneAt ?? c.done).length} of {t.checks.length} done</span>} flush>
                    <ul className="divide-y divide-line">
                      {t.checks.map((c) => {
                        const done = Boolean(c.doneAt ?? c.done);
                        return <li key={c.id}><label className="flex items-start gap-3 px-4 py-2.5"><Checkbox className="mt-0.5" checked={done} disabled={!t.canWork || over || busy === c.id} onCheckedChange={(on) => void act(c.id, () => api.post(`/tasks/${id}/steps/${c.id}`, { done: on === true }))} /><span><span className={cn(done && 'text-muted line-through')}>{c.text}</span>{done && c.doneBy && <span className="block text-[13px] text-muted">{c.doneBy}{c.doneAt && `, ${ago(c.doneAt)}`}</span>}</span></label></li>;
                      })}
                    </ul>
                  </Panel>
                )}
                <Panel title="Comments and changes" flush>
                  {t.comments.length === 0 ? <p className="px-4 py-3 text-muted">None yet.</p> : <ul className="divide-y divide-line">{t.comments.map((c) => <li key={c.id} className="px-4 py-3"><p className="max-w-prose whitespace-pre-line">{c.text}</p><p className="text-[13px] text-muted">{c.byName}, {ago(c.createdAt)}</p></li>)}</ul>}
                  <form className="border-t border-line p-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void act('comment', () => api.post(`/tasks/${id}/comments`, { text: text.trim() }), 'Comment added'); }}>
                    <Textarea aria-label="Add a comment" placeholder="Add a comment" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
                    <Button type="submit" className="mt-2" loading={busy === 'comment'} disabled={!text.trim()}>Add comment</Button>
                  </form>
                </Panel>
              </div>
              <div className="space-y-5">
                <Panel title="Task"><DetailList className="xl:grid-cols-1" items={[['Kind', TASK_KINDS[t.kind as keyof typeof TASK_KINDS]], ['Priority', <Badge key="p" tone={PRIORITIES[t.priority].tone}>{PRIORITIES[t.priority].label}</Badge>], ['Person', t.assignee?.name ?? 'Nobody yet'], ['Department', t.department.name], ['Branch', t.branch?.name], ['Due', day(t.dueOn)], ...(t.asset ? [['Asset', <Link key="a" className="text-brand hover:underline" to={`/assets/${t.asset.id}`}>{t.asset.name}</Link>] as [string, ReactNode]] : []), ...(t.about ? [['About', <Link key="b" className="text-brand hover:underline" to={`/people/${t.about.id}`}>{t.about.name}</Link>] as [string, ReactNode]] : []), ['Finished', t.finishedAt && day(t.finishedAt)]]} /></Panel>
                <Attachments subject="task" subjectId={id} />
              </div>
            </div>
            {open === 'edit' && <TaskForm record={t} onClose={() => setOpen(null)} />}
            <ConfirmDialog open={open === 'cancel'} onOpenChange={() => setOpen(null)} title="Cancel this task?" body="It stays in the list as cancelled." reasonLabel="Reason" confirmLabel="Cancel task" danger success="Task cancelled" onConfirm={(note) => api.post(`/tasks/${id}/status`, { to: 'CANCELLED', note }).then(refresh)} />
          </Page>
        );
      }}
    </RecordView>
  );
}

const USES = { JOINING: 'When someone joins', LEAVING: 'When someone leaves', REPEATING: 'On a schedule' };
const checklist = z.object({ name: requiredText(100), use: z.enum(['JOINING', 'LEAVING', 'REPEATING']), department: requiredPick, every: z.string(), nextOn: optionalDay, daysToFinish: wholeNumber(0, 365), steps: z.array(z.object({ text: requiredText(200) })).min(1, 'Add at least one step.') }).refine((v) => v.use !== 'REPEATING' || v.nextOn, { path: ['nextOn'], message: 'Choose a date.' });
function ChecklistForm({ record: c, onClose }: { record: Checklist | null; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(checklist), defaultValues: { name: c?.name ?? '', use: c?.use ?? ('JOINING' as Checklist['use']), department: optionOf(c?.department), every: c?.every ?? 'WEEK', nextOn: c?.nextOn ?? '', daysToFinish: String(c?.daysToFinish ?? 5), steps: c?.steps ?? [{ text: '' }] } });
  const steps = useFieldArray({ control: form.control, name: 'steps' });
  const use = useWatch({ control: form.control, name: 'use' });
  return (
    <FormDrawer open onClose={onClose} form={form} title={c ? 'Edit checklist' : 'Add a checklist'} description="Each time it’s needed, a task with these steps is added for the department." saveLabel="Save checklist" success="Checklist saved" fieldNames={{ departmentId: 'department' }} onSave={(v) => { const body = { name: v.name, use: v.use, departmentId: idOf(v.department), every: v.use === 'REPEATING' ? v.every : null, nextOn: v.use === 'REPEATING' ? v.nextOn : null, daysToFinish: Number(v.daysToFinish), steps: v.steps }; return (c ? api.patch(`/checklists/${c.id}`, body) : api.post('/checklists', body)).then(refresh); }}>
      <TextField control={form.control} name="name" label="Name" required />
      <SelectField control={form.control} name="use" label="Used" options={labels(USES)} className="half" />
      <PickerField control={form.control} name="department" label="Department that does it" source={recordSource('departments')} required className="half" />
      {use === 'REPEATING' && <><SelectField control={form.control} name="every" label="How often" options={labels(EVERY)} className="half" /><DateField control={form.control} name="nextOn" label="Next time" required className="half" /></>}
      <TextField control={form.control} name="daysToFinish" label="Days to finish it" inputMode="numeric" required />
      <fieldset><legend className="mb-2 text-[13px] font-medium">Steps</legend><ol className="space-y-2">{steps.fields.map((s, i) => <li key={s.id} className="flex items-start gap-2"><TextField control={form.control} name={`steps.${i}.text`} label={`Step ${i + 1}`} className="flex-1" /><Button variant="ghost" size="icon" className="mt-6" aria-label={`Remove step ${i + 1}`} disabled={steps.fields.length === 1} icon={<Trash2 />} onClick={() => steps.remove(i)} /></li>)}</ol><Button size="sm" icon={<Plus />} className="mt-2" onClick={() => steps.append({ text: '' })}>Add a step</Button></fieldset>
    </FormDrawer>
  );
}
export function ChecklistsPage() {
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['checklists'], queryFn: () => api.get<Checklist[]>('/checklists') });
  const [editing, setEditing] = useState<Checklist | 'new' | null>(null);
  const [removing, setRemoving] = useState<Checklist | null>(null);
  const add = <Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>Add checklist</Button>;
  return (
    <Page title="Checklists" description="Steps that are always the same, such as setting up a new person. They turn into tasks by themselves." actions={add}>
      <PanelView query={query}>
        {(rows) => rows.length === 0 ? <div className="rounded-lg border border-line bg-surface"><EmptyState title="No checklists yet" body="Add one for new starters, so nothing is forgotten." action={add} /></div> : (
          <div className="grid items-start gap-5 xl:grid-cols-2">
            {rows.map((c) => (
              <Panel key={c.id} title={c.name} description={`${USES[c.use]}${c.every ? `, ${EVERY[c.every as keyof typeof EVERY].toLowerCase()}, next ${day(c.nextOn)}` : ''}. ${c.department.name}, ${c.daysToFinish ? `within ${plural(c.daysToFinish, 'day', 'days')}` : 'the same day'}.`} action={<span className="flex"><Button variant="ghost" size="icon-sm" aria-label={`Edit ${c.name}`} icon={<Pencil />} onClick={() => setEditing(c)} /><Button variant="ghost" size="icon-sm" aria-label={`Remove ${c.name}`} icon={<Trash2 />} onClick={() => setRemoving(c)} /></span>}>
                <ol className="list-inside list-decimal space-y-1 text-ink-soft marker:text-muted">{c.steps.map((s, i) => <li key={i}>{s.text}</li>)}</ol>
              </Panel>
            ))}
          </div>
        )}
      </PanelView>
      {editing && <ChecklistForm record={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!removing} onOpenChange={() => setRemoving(null)} title={`Remove “${removing?.name}”?`} body="Tasks it already made stay." confirmLabel="Remove" danger success="Checklist removed" onConfirm={() => api.post(`/checklists/${removing!.id}/remove`).then(refresh)} />
    </Page>
  );
}
