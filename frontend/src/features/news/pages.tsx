import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState } from '@kore/ui/components/feedback/states';
import { DateField, PickerField, SelectField, SwitchField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { optionalDay, optionalPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ago, day, dayTime, plural } from '@kore/ui/utils/format';
import { PanelView } from '@/components/shared/record-view';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, optionOf, today } from '@/lib/values';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf, RecordStatus, Ref } from '@/types/api';

export interface Post { id: string; kind: 'NEWS' | 'POLICY'; title: string; body: string; branch: Ref | null; department: Ref | null; mustConfirm: boolean; byName: string; endsOn: string | null; status: RecordStatus; createdAt: string; readAt: string | null; confirmedAt: string | null; readCount?: number }

const schema = z.object({ kind: z.string(), title: requiredText(150), body: requiredText(10_000), branch: optionalPick, department: optionalPick, mustConfirm: z.boolean(), endsOn: optionalDay });
function PostForm({ record: p, onClose }: { record: Post | null; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { kind: p?.kind ?? 'NEWS', title: p?.title ?? '', body: p?.body ?? '', branch: optionOf(p?.branch), department: optionOf(p?.department), mustConfirm: p?.mustConfirm ?? false, endsOn: p?.endsOn ?? '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={p ? 'Edit post' : 'Write a post'} description={p ? undefined : 'Everyone it’s for gets a notification.'} saveLabel={p ? 'Save post' : 'Post it'} success={p ? 'Post saved' : 'Posted'} fieldNames={{ branchId: 'branch', departmentId: 'department' }} onSave={(v) => { const body = { kind: v.kind, title: v.title, body: v.body, branchId: idOf(v.branch), departmentId: idOf(v.department), mustConfirm: v.mustConfirm, endsOn: v.endsOn || null }; return (p ? api.patch(`/news/${p.id}`, body) : api.post('/news', body)).then(refresh); }}>
      <SelectField control={form.control} name="kind" label="Kind" options={[{ value: 'NEWS', label: 'News' }, { value: 'POLICY', label: 'Policy or rule' }]} />
      <TextField control={form.control} name="title" label="Title" required />
      <TextAreaField control={form.control} name="body" label="Text" rows={9} required />
      <PickerField control={form.control} name="branch" label="Only for branch" source={recordSource('branches')} noneLabel="Everyone" placeholder="Everyone" className="half" />
      <PickerField control={form.control} name="department" label="Only for department" source={recordSource('departments')} noneLabel="Everyone" placeholder="Everyone" className="half" />
      <DateField control={form.control} name="endsOn" label="Hide after" min={today()} />
      <SwitchField control={form.control} name="mustConfirm" label="People must confirm they read it" />
    </FormDrawer>
  );
}

function Readers({ post, onClose }: { post: Post; onClose: () => void }) {
  const query = useQuery({ queryKey: ['news', post.id, 'readers'], queryFn: () => api.get<{ id: string; name: string; department: string | null; readAt: string | null; confirmedAt: string | null }[]>(`/news/${post.id}/readers`) });
  return (
    <Drawer open onOpenChange={onClose} title="Who read it" description={post.title}>
      <PanelView query={query}>{(rows) => <ul className="divide-y divide-line">{[...rows].sort((a, b) => Number(!!a.readAt) - Number(!!b.readAt)).map((r) => <li key={r.id} className="flex justify-between gap-4 py-2.5"><span>{r.name}<span className="block text-[13px] text-muted">{r.department}</span></span><span className="text-right text-[13px] text-muted">{r.confirmedAt ? <>Confirmed<br />{dayTime(r.confirmedAt)}</> : r.readAt ? <>Read, {post.mustConfirm && 'not confirmed'}<br />{dayTime(r.readAt)}</> : <span className="text-warning">Not read yet</span>}</span></li>)}</ul>}</PanelView>
    </Drawer>
  );
}

export function NewsPage() {
  const can = useCan();
  const refresh = useRefresh();
  const list = useListState('');
  const manage = can('news.manage');
  const all = manage && list.values.all === '1';
  const params = { all: all || undefined, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['news', params], queryFn: () => api.get<PageOf<Post>>('/news', params), placeholderData: keepPreviousData });
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Post | null>(null);
  const [removing, setRemoving] = useState<Post | null>(null);
  const [reading, setReading] = useState<Post | null>(null);
  const [busy, setBusy] = useState(false);
  const show = (p: Post) => {
    setOpen(open === p.id ? null : p.id);
    if (!p.readAt && open !== p.id) void api.post(`/news/${p.id}/read`).then(refresh).catch(() => undefined);
  };
  const confirm = async (p: Post) => {
    setBusy(true);
    try {
      await api.post(`/news/${p.id}/confirm`);
      toast.success('Thank you, that’s recorded');
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  const add = manage && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Write a post</Button>;
  return (
    <Page title="News" description="Company news and rules everyone should know." actions={<>{manage && <Button aria-pressed={all} onClick={() => list.set({ all: all ? null : '1' })}>{all ? 'Show current only' : 'Show old posts too'}</Button>}{add}</>}>
      <PanelView query={query}>
        {({ data, meta }) => data.length === 0 ? <div className="rounded-lg border border-line bg-surface"><EmptyState title="No news yet" body="Posts appear here, and you get a notification." action={add} /></div> : (
          <>
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
              {data.map((p) => {
                const shown = open === p.id;
                return (
                  <li key={p.id}>
                    <button type="button" aria-expanded={shown} onClick={() => show(p)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-sunken">
                      {shown ? <ChevronDown className="mt-0.5 size-4 text-muted" /> : <ChevronRight className="mt-0.5 size-4 text-muted" />}
                      <span className="min-w-0 flex-1"><span className={p.readAt ? 'font-medium' : 'font-semibold'}>{p.title}</span><span className="block text-[13px] text-muted">{p.byName}, {ago(p.createdAt)}{[p.branch?.name, p.department?.name].filter(Boolean).length > 0 && `, for ${[p.branch?.name, p.department?.name].filter(Boolean).join(' and ')}`}</span></span>
                      <span className="flex gap-1.5">{p.status !== 'ACTIVE' && <Badge>Removed</Badge>}{p.kind === 'POLICY' && <Badge tone="info">Policy</Badge>}{!p.readAt ? <Badge tone="warning">New</Badge> : p.mustConfirm && !p.confirmedAt && <Badge tone="warning">Please confirm</Badge>}</span>
                    </button>
                    {shown && (
                      <div className="px-4 pb-5 pl-11">
                        <p className="max-w-prose leading-relaxed whitespace-pre-line">{p.body}</p>
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          {p.mustConfirm && (p.confirmedAt ? <span className="flex items-center gap-1.5 text-success"><Check className="size-4" /> You confirmed this on {day(p.confirmedAt)}</span> : <Button variant="primary" loading={busy} onClick={() => void confirm(p)}>I’ve read and understood this</Button>)}
                          {manage && <><Button size="sm" onClick={() => setReading(p)}>{plural(p.readCount ?? 0, 'person', 'people')} read it</Button><Button size="sm" onClick={() => setEditing(p)}>Edit</Button>{p.status === 'ACTIVE' && <Button size="sm" variant="ghost" onClick={() => setRemoving(p)}>Remove</Button>}</>}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {meta.totalPages > 1 && <div className="mt-4 flex items-center justify-between"><Button disabled={meta.page <= 1} onClick={() => list.set({ page: meta.page - 1 })}>Newer</Button><span className="text-[13px] text-muted">Page {meta.page} of {meta.totalPages}</span><Button disabled={meta.page >= meta.totalPages} onClick={() => list.set({ page: meta.page + 1 })}>Older</Button></div>}
          </>
        )}
      </PanelView>
      {(editing || (manage && list.values.new === '1')) && <PostForm key={editing?.id ?? 'new'} record={editing} onClose={() => { setEditing(null); if (list.values.new) list.set({ new: null }); }} />}
      {reading && <Readers post={reading} onClose={() => setReading(null)} />}
      <ConfirmDialog open={!!removing} onOpenChange={() => setRemoving(null)} title={`Remove “${removing?.title}”?`} body="Nobody will see it any more. Who read it is kept." confirmLabel="Remove" danger success="Post removed" onConfirm={() => api.post(`/news/${removing!.id}/remove`).then(refresh)} />
    </Page>
  );
}

// ---- Guides

interface Guide { id: string; title: string; topic: string; body: string; byName: string; status: RecordStatus; updatedAt?: string }
const guide = z.object({ title: requiredText(150), topic: requiredText(60), body: requiredText(50_000) });
function GuideForm({ record: g, onClose }: { record: Guide | null; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(guide), defaultValues: { title: g?.title ?? '', topic: g?.topic ?? '', body: g?.body ?? '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={g ? 'Edit guide' : 'Write a guide'} saveLabel="Save guide" success="Guide saved" onSave={(v) => (g ? api.patch(`/guides/${g.id}`, v) : api.post('/guides', v)).then(refresh)}>
      <TextField control={form.control} name="title" label="Title" placeholder="How to claim travel costs" required />
      <TextField control={form.control} name="topic" label="Topic" placeholder="Money" hint="Guides with the same topic are grouped together." required />
      <TextAreaField control={form.control} name="body" label="Text" rows={16} required />
    </FormDrawer>
  );
}
export function GuidesPage() {
  const refresh = useRefresh();
  const manage = useCan()('news.manage');
  const list = useListState('topic:asc');
  const query = useQuery({ queryKey: ['guides', list.search], queryFn: () => api.get<PageOf<Guide>>('/guides', { status: 'ACTIVE', pageSize: 100, sort: 'topic:asc', search: list.search }), placeholderData: keepPreviousData });
  const [editing, setEditing] = useState<Guide | 'new' | null>(null);
  const [removing, setRemoving] = useState<Guide | null>(null);
  const add = manage && <Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>Write a guide</Button>;
  const now = query.data?.data.find((g) => g.id === list.values.guide) ?? query.data?.data[0];
  const topics = [...new Set(query.data?.data.map((g) => g.topic))];
  return (
    <Page title="Guides" description="How things are done here." actions={add}>
      <PanelView query={query}>
        {({ data }) => data.length === 0 && !list.search ? <div className="rounded-lg border border-line bg-surface"><EmptyState title="No guides yet" body="Write down the things people keep asking about." action={add} /></div> : (
          <div className="grid items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
            <nav aria-label="Guides" className="rounded-lg border border-line bg-surface p-3">
              <SearchGuides value={list.search} onChange={(search) => list.set({ search: search || null, guide: null })} />
              {topics.map((t) => <section key={t} className="mt-3"><h2 className="px-2 text-[13px] text-muted">{t}</h2><ul>{data.filter((g) => g.topic === t).map((g) => <li key={g.id}><button type="button" aria-current={g.id === now?.id || undefined} onClick={() => list.set({ guide: g.id })} className="w-full rounded-md px-2 py-1.5 text-left hover:bg-sunken aria-[current]:bg-brand-wash aria-[current]:font-medium aria-[current]:text-brand">{g.title}</button></li>)}</ul></section>)}
              {data.length === 0 && <p className="px-2 pt-3 text-muted">Nothing matches.</p>}
            </nav>
            {now && <Panel title={now.title} description={`${now.topic}, written by ${now.byName}`} action={manage && <span className="flex gap-2"><Button size="sm" onClick={() => setEditing(now)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => setRemoving(now)}>Archive</Button></span>}><p className="max-w-prose leading-relaxed whitespace-pre-line">{now.body}</p></Panel>}
          </div>
        )}
      </PanelView>
      {editing && <GuideForm record={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!removing} onOpenChange={() => setRemoving(null)} title={`Archive “${removing?.title}”?`} body="Staff won’t see it any more." confirmLabel="Archive" danger success="Guide archived" onConfirm={() => api.post(`/guides/${removing!.id}/archive`).then(refresh)} />
    </Page>
  );
}
function SearchGuides({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  return <form onSubmit={(e) => { e.preventDefault(); onChange(text.trim()); }}><input type="search" aria-label="Search guides" placeholder="Search guides" value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) onChange(''); }} className="h-9 w-full rounded-md border border-line-strong bg-surface px-3 outline-none focus:border-brand focus:ring-3 focus:ring-brand/12" /></form>;
}
