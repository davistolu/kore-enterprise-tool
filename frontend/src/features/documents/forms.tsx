import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DateField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { optionalDay, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { FileField } from '@/components/shared/file-field';
import { useRefresh } from '@/hooks/use-refresh';
import { labels, textOrNull } from '@/lib/values';
import { CLASSES, type DocRecord, type Folder } from './types';

const file = z.custom<File | null>().refine((f) => f instanceof File, 'Choose a file.').refine((f) => !f || f.size <= 20 * 1024 * 1024, 'Use a file of 20 MB or less.');
const add = z.object({ title: requiredText(150), folder: z.string().min(1, 'Choose a folder.'), category: optionalText(60), classification: z.string(), expiresOn: optionalDay, file });

/** Folders shown with their parents, so two folders with the same name can be told apart. */
export function folderOptions(folders: Folder[]) {
  const path = (f: Folder): string => { const up = folders.find((x) => x.id === f.parentId); return up ? `${path(up)} / ${f.name}` : f.name; };
  return folders.map((f) => ({ value: f.id, label: path(f) })).sort((a, b) => a.label.localeCompare(b.label));
}

/** Goes into a folder, or straight into one employee's own folder. */
export function AddDocument({ folders, folderId, employee, onClose, onAdded }: { folders?: Folder[]; folderId?: string; employee?: { id: string; name: string }; onClose: () => void; onAdded?: (id: string) => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(add), defaultValues: { title: '', folder: employee ? 'employee' : (folderId ?? ''), category: '', classification: employee ? 'CONFIDENTIAL' : 'INTERNAL', expiresOn: '', file: null as File | null } });
  const classification = useWatch({ control: form.control, name: 'classification' });
  return (
    <FormDrawer
      open onClose={onClose} form={form} title={employee ? `Add a document for ${employee.name}` : 'Add a document'} saveLabel="Add document" success="Document added" fieldNames={{ folderId: 'folder' }}
      onSave={async (v) => {
        const body = new FormData();
        for (const [k, x] of Object.entries({ title: v.title, category: v.category, classification: v.classification, expiresOn: v.expiresOn, [employee ? 'employeeId' : 'folderId']: employee?.id ?? v.folder })) if (x) body.append(k, x);
        body.append('file', v.file!);
        const { id } = await api.post<{ id: string }>('/documents', body);
        refresh();
        onAdded?.(id);
      }}
    >
      <FileField control={form.control} name="file" label="File" />
      <TextField control={form.control} name="title" label="Title" required />
      {!employee && folders && <SelectField control={form.control} name="folder" label="Folder" placeholder="Choose a folder" options={folderOptions(folders)} required />}
      <SelectField control={form.control} name="classification" label="Who can see it" hint={CLASSES[classification].about} options={labels(CLASSES)} />
      <TextField control={form.control} name="category" label="Kind" placeholder="Contract, policy, licence" className="half" />
      <DateField control={form.control} name="expiresOn" label="Runs out on" className="half" />
    </FormDrawer>
  );
}

const edit = add.omit({ file: true });
export function EditDocument({ doc: d, folders, onClose }: { doc: DocRecord; folders: Folder[]; onClose: () => void }) {
  const refresh = useRefresh();
  const personal = Boolean(d.folder.employeeId);
  const form = useForm({ resolver: zodResolver(edit), defaultValues: { title: d.title, folder: d.folder.id, category: d.category ?? '', classification: d.classification, expiresOn: d.expiresOn ?? '' } });
  const classification = useWatch({ control: form.control, name: 'classification' });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Edit document" saveLabel="Save" success="Document saved" fieldNames={{ folderId: 'folder' }} onSave={(v) => api.patch(`/documents/${d.id}`, { title: v.title, category: textOrNull(v.category), classification: v.classification, expiresOn: v.expiresOn || null, ...(!personal && { folderId: v.folder }) }).then(refresh)}>
      <TextField control={form.control} name="title" label="Title" required />
      {!personal && <SelectField control={form.control} name="folder" label="Folder" options={folderOptions(folders)} required />}
      <SelectField control={form.control} name="classification" label="Who can see it" hint={CLASSES[classification].about} options={labels(CLASSES)} />
      <TextField control={form.control} name="category" label="Kind" className="half" />
      <DateField control={form.control} name="expiresOn" label="Runs out on" className="half" />
    </FormDrawer>
  );
}

const version = z.object({ note: optionalText(300), file });
export function NewVersion({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(version), defaultValues: { note: '', file: null as File | null } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Add a new version" description="People open the newest one. Older versions stay in the list." saveLabel="Add version" success="New version added" onSave={(v) => { const body = new FormData(); if (v.note) body.append('note', v.note); body.append('file', v.file!); return api.post(`/documents/${id}/versions`, body).then(refresh); }}>
      <FileField control={form.control} name="file" label="File" />
      <TextAreaField control={form.control} name="note" label="What changed" />
    </FormDrawer>
  );
}
