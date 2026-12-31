import { useId, useRef } from 'react';
import { FileArchive, FileText, X } from 'lucide-react';
import { type FieldValues, useFieldArray, type UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import { FieldShell, TextField } from '@kore/ui/components/forms/fields';
import { Button } from '@kore/ui/components/ui/button';
import { requiredText } from '@kore/ui/lib/schemas';
import { ApiError } from '@kore/ui/services/api';
import { DOCUMENT_ACCEPT, fileSize } from '@/components/shared/attachments';

/** The same limit as the server's. */
export const LARGEST_MB = 100;
export const FILE_KINDS = `PDF, Word, Excel, PowerPoint, a picture, text, or a compressed file (ZIP, RAR, 7Z, TAR, GZ). Up to ${LARGEST_MB} MB each.`;
const MOST = 20;
const ENDINGS = DOCUMENT_ACCEPT.split(',');
const COMPRESSED = /\.(zip|rar|7z|tar|gz|tgz)$/i;

/** Why a file would be refused, known before it is sent. Dropped files skip the picker's own list of kinds. */
export function problemWith(f: File): string | undefined {
  if (!ENDINGS.some((e) => f.name.toLowerCase().endsWith(e))) return 'This kind of file isn’t accepted. Remove it to continue.';
  if (!f.size) return 'This file is empty. Remove it to continue.';
  if (f.size > LARGEST_MB * 1024 * 1024) return `This file is larger than ${LARGEST_MB} MB. Remove it to continue.`;
}

export interface ToSend { file: File; title: string }
const one = z.object({ file: z.custom<File>((f) => f instanceof File), title: requiredText(150) }).superRefine((v, ctx) => {
  const message = problemWith(v.file);
  if (message) ctx.addIssue({ code: 'custom', path: ['title'], message });
});
export const toSend = z.array(one).min(1, 'Choose at least one file.').max(MOST, `Add up to ${MOST} files at a time.`);

/** A title to start from: the file's name without its ending. */
export const titleFrom = (name: string) => name.replace(/(\.tar)?\.[^.]+$/i, '').replace(/_+/g, ' ').trim().slice(0, 150) || name.slice(0, 150);

/** Sends files one after another. A refused file doesn't stop the others, but losing the connection or the right to add does. */
export async function sendAll(files: ToSend[], send: (f: ToSend, i: number) => Promise<{ id: string }>): Promise<{ ids: string[]; left: (ToSend & { problem?: string })[]; error?: unknown }> {
  const ids: string[] = [];
  const left: (ToSend & { problem?: string })[] = [];
  for (const [i, f] of files.entries()) {
    try {
      ids.push((await send(f, i)).id);
    } catch (e) {
      const problem = e instanceof ApiError ? (e.fields.file ?? e.fields.title) : undefined;
      if (!problem) return { ids, left: [...left, ...files.slice(i)], error: e };
      left.push({ ...f, problem });
    }
  }
  return { ids, left };
}

/** Several files at once, each with its own title. */
export function FilesField<T extends FieldValues & { files: ToSend[] }>({ form: any, sending }: { form: UseFormReturn<T>; sending: number | null }) {
  const form = any as unknown as UseFormReturn<{ files: ToSend[] }>;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'files' });
  const errors = form.formState.errors.files;
  const busy = sending !== null;
  const pick = (list: FileList | null) => {
    if (busy || !list?.length) return;
    const have = form.getValues('files');
    const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
    append([...list].filter((f) => !have.some((h) => same(h.file, f))).map((file) => ({ file, title: titleFrom(file.name) })), { shouldFocus: false });
    void form.trigger('files');
  };
  return (
    <FieldShell id={id} label="Files" hint={FILE_KINDS} required error={errors?.root?.message ?? errors?.message}>
      <input ref={input} id={id} type="file" multiple accept={DOCUMENT_ACCEPT} className="sr-only" disabled={busy} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files); }} className="rounded-md border border-dashed border-line-strong bg-sunken">
        {fields.length > 0 && (
          <ul className="divide-y divide-line border-b border-line">
            {fields.map((f, i) => {
              const Icon = COMPRESSED.test(f.file.name) ? FileArchive : FileText;
              return (
                <li key={f.id} className="px-3 py-3">
                  <div className="mb-2 flex items-center gap-2">
                    <Icon className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">{f.file.name} <span className="text-[13px] text-muted">{fileSize(f.file.size)}</span></span>
                    {busy ? <span className="text-[13px] text-muted">{i < sending ? 'Done' : i === sending ? 'Sending…' : 'Waiting'}</span> : <Button variant="ghost" size="icon-sm" aria-label={`Remove ${f.file.name}`} icon={<X />} onClick={() => { remove(i); void form.trigger('files'); }} />}
                  </div>
                  <TextField control={form.control} name={`files.${i}.title`} label="Title" required disabled={busy} />
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex min-h-14 items-center gap-3 px-3 py-2">
          <span className="flex-1 text-muted">{fields.length > 1 ? 'What you choose below applies to all of them.' : fields.length ? '' : 'Drop files here, or choose them. You can pick several.'}</span>
          <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>{fields.length ? 'Add more' : 'Choose files'}</Button>
        </div>
      </div>
    </FieldShell>
  );
}
