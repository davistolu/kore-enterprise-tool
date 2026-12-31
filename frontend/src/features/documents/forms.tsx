import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { DateField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { optionalDay, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api, ApiError } from '@kore/ui/services/api';
import { DOCUMENT_ACCEPT } from '@/components/shared/attachments';
import { FileField } from '@/components/shared/file-field';
import { useRefresh } from '@/hooks/use-refresh';
import { labels, textOrNull } from '@/lib/values';
import { FILE_KINDS, FilesField, LARGEST_MB, sendAll, toSend, type ToSend } from './files-field';
import { CLASSES, type DocRecord, type Folder } from './types';

const file = z.custom<File | null>().refine((f) => f instanceof File, 'Choose a file.').refine((f) => !f || f.size <= LARGEST_MB * 1024 * 1024, `Use a file of ${LARGEST_MB} MB or less.`);
const about = z.object({ folder: z.string().min(1, 'Choose a folder.'), category: optionalText(60), classification: z.string(), expiresOn: optionalDay });
const add = about.extend({ files: toSend });

/** Folders shown with their parents, so two folders with the same name can be told apart. */
export function folderOptions(folders: Folder[]) {
  const path = (f: Folder): string => { const up = folders.find((x) => x.id === f.parentId); return up ? `${path(up)} / ${f.name}` : f.name; };
  return folders.map((f) => ({ value: f.id, label: path(f) })).sort((a, b) => a.label.localeCompare(b.label));
}

/** One or more files, each kept as its own document. They go into a folder, or straight into one employee's own folder. */
export function AddDocument({ folders, folderId, employee, onClose, onAdded }: { folders?: Folder[]; folderId?: string; employee?: { id: string; name: string }; onClose: () => void; onAdded?: (id: string) => void }) {
  const refresh = useRefresh();
  const [sending, setSending] = useState<number | null>(null);
  const form = useForm({ resolver: zodResolver(add), defaultValues: { files: [] as ToSend[], folder: employee ? 'employee' : (folderId ?? ''), category: '', classification: employee ? 'CONFIDENTIAL' : 'INTERNAL', expiresOn: '' } });
  const classification = useWatch({ control: form.control, name: 'classification' });
  const count = useWatch({ control: form.control, name: 'files' }).length;
  const many = count > 1 ? `${count} documents` : 'document';
  return (
    <FormDrawer
      open onClose={onClose} form={form} title={employee ? `Add documents for ${employee.name}` : 'Add documents'} saveLabel={sending !== null && count > 1 ? `Adding ${sending + 1} of ${count}` : `Add ${many}`} success={count > 1 ? `${many} added` : 'Document added'} fieldNames={{ folderId: 'folder' }}
      onSave={async (v) => {
        const { ids, left, error } = await sendAll(v.files, (f, i) => {
          setSending(i);
          const body = new FormData();
          for (const [k, x] of Object.entries({ title: f.title, category: v.category, classification: v.classification, expiresOn: v.expiresOn, [employee ? 'employeeId' : 'folderId']: employee?.id ?? v.folder })) if (x) body.append(k, x);
          body.append('file', f.file);
          return api.post<{ id: string }>('/documents', body);
        });
        setSending(null);
        if (ids.length) refresh();
        if (!left.length) {
          if (ids.length === 1 && v.files.length === 1) onAdded?.(ids[0]);
          return;
        }
        // Only what wasn't added stays in the form, so trying again never adds the same file twice.
        form.setValue('files', left.map(({ file: f, title }) => ({ file: f, title })), { shouldDirty: true });
        left.forEach((f, i) => f.problem && form.setError(`files.${i}.title`, { message: f.problem }));
        if (ids.length) toast.success(ids.length === 1 ? '1 document added' : `${ids.length} documents added`);
        if (error) throw error;
        throw new ApiError(422, 'files_refused', left.length === 1 ? 'One file wasn’t added. See why below.' : `${left.length} files weren’t added. See why below.`);
      }}
    >
      <FilesField form={form} sending={sending} />
      {!employee && folders && <SelectField control={form.control} name="folder" label="Folder" placeholder="Choose a folder" options={folderOptions(folders)} required />}
      <SelectField control={form.control} name="classification" label="Who can see it" hint={CLASSES[classification].about} options={labels(CLASSES)} />
      <TextField control={form.control} name="category" label="Kind" placeholder="Contract, policy, licence" className="half" />
      <DateField control={form.control} name="expiresOn" label="Runs out on" className="half" />
    </FormDrawer>
  );
}

const edit = about.extend({ title: requiredText(150) });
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
      <FileField control={form.control} name="file" label="File" hint={FILE_KINDS} accept={DOCUMENT_ACCEPT} />
      <TextAreaField control={form.control} name="note" label="What changed" />
    </FormDrawer>
  );
}
