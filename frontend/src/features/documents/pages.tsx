import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, Folder as FolderIcon, FolderOpen, FolderPlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { PickerField, SelectField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { type Option, Picker } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { cn } from '@kore/ui/lib/cn';
import { optionalPick, requiredText } from '@kore/ui/lib/schemas';
import { api, download } from '@kore/ui/services/api';
import { ago, day, dayTime } from '@kore/ui/utils/format';
import { ApprovalTrail } from '@/components/shared/approval-trail';
import { fileSize } from '@/components/shared/attachments';
import { None, TitleCell } from '@/components/shared/cells';
import { RecordView } from '@/components/shared/record-view';
import { useOpenNew } from '@/hooks/use-open-new';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, labels, today } from '@/lib/values';
import { colleagueSource, recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { AddDocument, EditDocument, folderOptions, NewVersion } from './forms';
import { CLASSES, type Doc, DOC_STATUS, type DocRecord, type Folder } from './types';

const Expiry = ({ on }: { on: string | null }) => (on ? <span className={on < today() ? 'font-medium text-danger' : ''}>{on < today() ? `Ran out ${day(on)}` : day(on)}</span> : <None>Never</None>);
export const DOC_COLUMNS: Column<Doc>[] = [
  { id: 'title', header: 'Document', sort: 'title', cell: (d) => <TitleCell to={`/documents/${d.id}`} title={d.title} detail={`${d.fileName}, ${fileSize(d.size)}`} /> },
  { id: 'folder', header: 'Folder', cell: (d) => d.folder.name },
  { id: 'category', header: 'Kind', cell: (d) => d.category ?? <None>Not set</None> },
  { id: 'class', header: 'Who can see it', cell: (d) => CLASSES[d.classification].label },
  { id: 'expires', header: 'Runs out', cell: (d) => <Expiry on={d.expiresOn} /> },
  { id: 'changed', header: 'Changed', cell: (d) => ago(d.changedAt) },
  { id: 'owner', header: 'Added by', hiddenByDefault: true, cell: (d) => d.ownerName },
  { id: 'status', header: 'Status', cell: (d) => <Badge tone={DOC_STATUS[d.status].tone}>{DOC_STATUS[d.status].label}</Badge> },
];

const folder = z.object({ name: requiredText(80), parent: z.string(), department: optionalPick });
function FolderForm({ record: f, folders, parent, onClose }: { record: Folder | null; folders: Folder[]; parent?: string; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(folder), defaultValues: { name: f?.name ?? '', parent: parent ?? '', department: null as Option | null } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={f ? 'Rename folder' : 'Add a folder'} saveLabel="Save folder" success="Folder saved" fieldNames={{ parentId: 'parent', departmentId: 'department' }} onSave={(v) => (f ? api.patch(`/folders/${f.id}`, { name: v.name }) : api.post('/folders', { name: v.name, parentId: v.parent || null, departmentId: idOf(v.department) })).then(refresh)}>
      <TextField control={form.control} name="name" label="Name" required />
      {!f && <><SelectField control={form.control} name="parent" label="Inside" placeholder="Nothing, it’s at the top" options={folderOptions(folders)} /><PickerField control={form.control} name="department" label="Only for" source={recordSource('departments')} noneLabel="Everyone" placeholder="Everyone" /></>}
    </FormDrawer>
  );
}

function Tree({ folders, parent, chosen, onChoose, depth = 0 }: { folders: Folder[]; parent: string | null; chosen?: string; onChoose: (id: string) => void; depth?: number }) {
  // A folder whose parent this person can't see is shown at the top, so it is never lost.
  const here = folders.filter((f) => (parent ? f.parentId === parent : !f.parentId || !folders.some((x) => x.id === f.parentId)));
  if (!here.length) return null;
  return (
    <ul>
      {here.map((f) => {
        const on = f.id === chosen;
        const Icon = on ? FolderOpen : FolderIcon;
        return (
          <li key={f.id}>
            <button type="button" aria-pressed={on} onClick={() => onChoose(f.id)} style={{ paddingLeft: 12 + depth * 18 }} className={cn('flex h-9 w-full items-center gap-2 rounded-md pr-3 text-left', on ? 'bg-brand-wash font-medium text-brand' : 'hover:bg-sunken')}>
              <Icon className="size-4 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{f.name}</span>{f.department && <span className="truncate text-xs text-muted">{f.department.name}</span>}<span className="text-xs text-muted tabular-nums">{f.count}</span>
            </button>
            <Tree folders={folders} parent={f.id} chosen={chosen} onChoose={onChoose} depth={depth + 1} />
          </li>
        );
      })}
    </ul>
  );
}

export function DocumentsPage() {
  const go = useNavigate();
  const openNew = useOpenNew();
  const can = useCan();
  const refresh = useRefresh();
  const list = useListState('');
  const { folder: chosen, expiring } = list.values;
  const { data: folders = [] } = useQuery({ queryKey: ['folders'], queryFn: () => api.get<Folder[]>('/folders') });
  const params = { folderId: chosen, status: list.values.status, classification: list.values.who, expiring: expiring ? true : undefined, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['documents', params], queryFn: () => api.get<PageOf<Doc>>('/documents', params), placeholderData: keepPreviousData });
  const [editing, setEditing] = useState<Folder | 'new' | null>(null);
  const [removing, setRemoving] = useState<Folder | null>(null);
  const now = folders.find((f) => f.id === chosen);
  const add = can('documents.add') && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Add documents</Button>;
  const manage = can('documents.manage');
  return (
    <Page title="Documents" description="Company files in one place. You only see what you’re allowed to open." actions={add}>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="Folders" className="rounded-lg border border-line bg-surface p-2">
          <button type="button" aria-pressed={!chosen} onClick={() => list.set({ folder: null })} className={cn('flex h-9 w-full items-center rounded-md px-3 text-left', chosen ? 'hover:bg-sunken' : 'bg-brand-wash font-medium text-brand')}>All documents</button>
          <Tree folders={folders} parent={null} chosen={chosen} onChoose={(id) => list.set({ folder: id })} />
          {manage && (
            <div className="mt-2 flex flex-wrap gap-1 border-t border-line pt-2">
              <Button size="sm" variant="ghost" icon={<FolderPlus />} onClick={() => setEditing('new')}>Add folder</Button>
              {now && <><Button size="icon-sm" variant="ghost" aria-label={`Rename ${now.name}`} icon={<Pencil />} onClick={() => setEditing(now)} /><Button size="icon-sm" variant="ghost" aria-label={`Remove ${now.name}`} icon={<Trash2 />} onClick={() => setRemoving(now)} /></>}
            </div>
          )}
        </nav>
        <DataTable
          name="documents" columns={DOC_COLUMNS} query={query} list={list} noun={['document', 'documents']} searchPlaceholder="Search title or kind" filterKeys={['status', 'who', 'expiring']} onRowClick={(d) => void go(`/documents/${d.id}`)}
          filters={<><FilterSelect label="Who can see it" value={list.values.who} onChange={(who) => list.set({ who })} options={labels(CLASSES)} /><FilterSelect label="Status" value={list.values.status} onChange={(status) => list.set({ status })} options={labels(DOC_STATUS)} /><Button aria-pressed={!!expiring} variant={expiring ? 'primary' : 'secondary'} onClick={() => list.set({ expiring: expiring ? null : '1' })}>Running out soon</Button></>}
          empty={{ title: now ? `Nothing in ${now.name} yet` : 'No documents yet', body: 'Add contracts, policies and anything staff need to find.', action: add }}
        />
      </div>
      {list.values.new === '1' && <AddDocument folders={folders} folderId={chosen} onClose={() => list.set({ new: null })} onAdded={(id) => openNew(`/documents/${id}`)} />}
      {editing && <FolderForm record={editing === 'new' ? null : editing} folders={folders} parent={chosen} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!removing} onOpenChange={() => setRemoving(null)} title={`Remove ${removing?.name}?`} body="Only an empty folder can be removed." confirmLabel="Remove" danger success="Folder removed" onConfirm={async () => { await api.delete(`/folders/${removing!.id}`); list.set({ folder: null }); refresh(); }} />
    </Page>
  );
}

function ShareDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefresh();
  const [person, setPerson] = useState<Option | null>(null);
  const [department, setDepartment] = useState<Option | null>(null);
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      await api.post(`/documents/${id}/shares`, person ? { userId: person.id } : { departmentId: department!.id });
      toast.success(`Shared with ${(person ?? department)!.name}`);
      refresh();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <Dialog open onOpenChange={onClose} title="Share this document" description="They can open it, whatever its setting. They get a notification." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!person && !department} onClick={() => void share()}>Share</Button></>}>
      <div className="space-y-4">
        <div><label htmlFor="share-person" className="mb-1.5 block text-[13px] font-medium">A person</label><Picker id="share-person" value={person} onChange={(o) => { setPerson(o); setDepartment(null); }} source={colleagueSource} placeholder="Choose a person" /></div>
        <div><label htmlFor="share-department" className="mb-1.5 block text-[13px] font-medium">Or everyone in a department</label><Picker id="share-department" value={department} onChange={(o) => { setDepartment(o); setPerson(null); }} source={recordSource('departments')} placeholder="Choose a department" /></div>
      </div>
    </Dialog>
  );
}

export function DocumentPage() {
  const { id = '' } = useParams();
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['documents', id], queryFn: () => api.get<DocRecord>(`/documents/${id}`) });
  const { data: folders = [] } = useQuery({ queryKey: ['folders'], queryFn: () => api.get<Folder[]>('/folders') });
  const [open, setOpen] = useState<'edit' | 'version' | 'share' | 'archive' | null>(null);
  const [unsharing, setUnsharing] = useState<{ id: string; name: string } | null>(null);
  const save = (version?: number) => void download(`/documents/${id}/file`, version ? { version } : {}).then(refresh).catch((e: Error) => toast.error(e.message));
  const view = (version?: number) => `/api/v1/documents/${id}/file?view=true${version ? `&version=${version}` : ''}`;
  return (
    <RecordView query={query}>
      {(d) => (
        <Page
          title={d.title} description={`${d.fileName}, ${fileSize(d.size)}`} meta={<Badge tone={DOC_STATUS[d.status].tone}>{DOC_STATUS[d.status].label}</Badge>}
          actions={<>{d.canEdit && d.status !== 'ARCHIVED' && <><Button onClick={() => setOpen('archive')}>Archive</Button><Button icon={<Pencil />} onClick={() => setOpen('edit')}>Edit</Button><Button onClick={() => setOpen('version')}>New version</Button></>}{d.canEdit && d.status === 'ARCHIVED' && <Button onClick={() => setOpen('archive')}>Restore</Button>}<Button icon={<Download />} onClick={() => save()}>Download</Button>{d.viewable && <a className={buttonStyles({ variant: 'primary' })} href={view()} target="_blank" rel="noreferrer"><ExternalLink /> Open</a>}</>}
        >
          <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
            <div className="space-y-5">
              <Panel title="About it"><DetailList items={[['Folder', d.folder.name], ['Kind', d.category], ['Who can see it', <span key="c">{CLASSES[d.classification].label}<span className="block text-[13px] text-muted">{CLASSES[d.classification].about}</span></span>], ['Runs out on', d.expiresOn && <Expiry on={d.expiresOn} />], ['Added by', d.ownerName], ['Added on', day(d.createdAt)]]} /></Panel>
              <Panel title="Versions" flush>
                <ul className="divide-y divide-line">
                  {d.versions.map((v) => <li key={v.number} className="flex items-center gap-3 px-4 py-3"><span className="w-20 font-medium">Version {v.number}</span><span className="min-w-0 flex-1"><span className="block truncate">{v.name}</span><span className="block text-[13px] text-muted">{v.byName}, {ago(v.createdAt)}{v.note && `: ${v.note}`}</span></span>{v.viewable && <a className={buttonStyles({ size: 'sm' })} href={view(v.number)} target="_blank" rel="noreferrer">Open</a>}<Button variant="ghost" size="icon-sm" aria-label={`Download version ${v.number}`} icon={<Download />} onClick={() => save(v.number)} /></li>)}
                </ul>
              </Panel>
            </div>
            <div className="space-y-5">
              <ApprovalTrail approvals={d.approvals} />
              {d.canEdit && (
                <>
                  <Panel title="Shared with" action={<Button size="sm" onClick={() => setOpen('share')}>Share</Button>} flush>
                    {d.shares.length === 0 ? <p className="px-4 py-3 text-muted">Nobody extra.</p> : <ul className="divide-y divide-line">{d.shares.map((s) => <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5"><span>{s.name}<span className="block text-[13px] text-muted">Shared by {s.byName}</span></span><Button variant="ghost" size="icon-sm" aria-label={`Stop sharing with ${s.name}`} icon={<X />} onClick={() => setUnsharing(s)} /></li>)}</ul>}
                  </Panel>
                  <Panel title="Who opened it" flush>{d.opened.length === 0 ? <p className="px-4 py-3 text-muted">Nobody yet.</p> : <ul className="max-h-72 divide-y divide-line overflow-y-auto">{d.opened.map((o) => <li key={o.id} className="flex justify-between gap-3 px-4 py-2.5"><span>{o.byName}</span><span className="text-[13px] text-muted">{dayTime(o.createdAt)}</span></li>)}</ul>}</Panel>
                </>
              )}
            </div>
          </div>
          {open === 'edit' && <EditDocument doc={d} folders={folders} onClose={() => setOpen(null)} />}
          {open === 'version' && <NewVersion id={id} onClose={() => setOpen(null)} />}
          {open === 'share' && <ShareDialog id={id} onClose={() => setOpen(null)} />}
          <ConfirmDialog open={open === 'archive'} onOpenChange={() => setOpen(null)} title={d.status === 'ARCHIVED' ? 'Restore this document?' : 'Archive this document?'} body={d.status === 'ARCHIVED' ? 'People who could see it before will see it again.' : 'It’s hidden from lists. You can restore it later.'} confirmLabel={d.status === 'ARCHIVED' ? 'Restore' : 'Archive'} success={d.status === 'ARCHIVED' ? 'Document restored' : 'Document archived'} onConfirm={() => api.post(`/documents/${id}/${d.status === 'ARCHIVED' ? 'restore' : 'archive'}`).then(refresh)} />
          <ConfirmDialog open={!!unsharing} onOpenChange={() => setUnsharing(null)} title={`Stop sharing with ${unsharing?.name}?`} body="They can’t open it any more, unless its setting lets them." confirmLabel="Stop sharing" danger success="Sharing stopped" onConfirm={() => api.delete(`/documents/${id}/shares/${unsharing!.id}`).then(refresh)} />
        </Page>
      )}
    </RecordView>
  );
}

/** The files in one person's own folder, on their record. */
export function EmployeeDocuments({ id, name }: { id: string; name: string }) {
  const can = useCan();
  const go = useNavigate();
  const list = useListState('');
  const [adding, setAdding] = useState(false);
  const params = { employeeId: id, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['documents', params], queryFn: () => api.get<PageOf<Doc>>('/documents', params), placeholderData: keepPreviousData });
  const add = can('documents.manage') && <Button icon={<Plus />} onClick={() => setAdding(true)}>Add documents</Button>;
  return (
    <>
      <DataTable name="employee-documents" columns={DOC_COLUMNS.filter((c) => c.id !== 'folder')} query={query} list={list} noun={['document', 'documents']} filters={add} onRowClick={(d) => void go(`/documents/${d.id}`)} empty={{ title: 'No documents yet', body: `Keep ${name}’s contract, certificates and letters here.` }} />
      {adding && <AddDocument employee={{ id, name }} onClose={() => setAdding(false)} />}
    </>
  );
}
