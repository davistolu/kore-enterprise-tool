import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText, Paperclip, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { Button } from '@kore/ui/components/ui/button';
import { Panel } from '@kore/ui/components/ui/display';
import { api, download } from '@kore/ui/services/api';
import { ago } from '@kore/ui/utils/format';
import { PanelView } from './record-view';

interface FileRow { id: string; name: string; label: string | null; size: number; byName: string; createdAt: string; viewable: boolean }
export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.pptx,.csv,.txt';
/** Documents may also be compressed files. */
export const DOCUMENT_ACCEPT = `${ACCEPT},.zip,.rar,.7z,.tar,.gz,.tgz`;

/** Files kept with a record, such as receipts, quotes and CVs. */
export function Attachments({ subject, subjectId, title = 'Files', hint = 'Nothing is attached yet.', flush }: { subject: string; subjectId: string; title?: string; hint?: string; flush?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<FileRow | null>(null);
  const query = useQuery({ queryKey: ['files', subject, subjectId], queryFn: () => api.get<{ canChange: boolean; files: FileRow[] }>('/files', { subject, subjectId }) });
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    let done = 0;
    for (const file of files) {
      const form = new FormData();
      form.append('subject', subject);
      form.append('subjectId', subjectId);
      form.append('file', file);
      try {
        await api.post('/files', form);
        done++;
      } catch (e) {
        toast.error(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (done) toast.success(done === 1 ? 'File added' : `${done} files added`);
    if (input.current) input.current.value = '';
    setBusy(false);
    void query.refetch();
  };
  const body = (
    <PanelView query={query}>
      {({ files, canChange }) => (
        <>
          {files.length === 0 ? <p className="px-4 py-3 text-muted">{hint}</p> : (
            <ul className="divide-y divide-line">
              {files.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-4 py-2.5">
                  <FileText className="size-4 shrink-0 text-muted" />
                  <div className="min-w-0 flex-1">
                    {f.viewable ? <a href={`/api/v1/files/${f.id}?view=true`} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{f.name}</a> : <span className="block truncate font-medium">{f.name}</span>}
                    <span className="block text-[13px] text-muted">{fileSize(f.size)}, {f.byName}, {ago(f.createdAt)}</span>
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label={`Download ${f.name}`} icon={<Download />} onClick={() => void download(`/files/${f.id}`).catch((e: Error) => toast.error(e.message))} />
                  {canChange && <Button variant="ghost" size="icon-sm" aria-label={`Remove ${f.name}`} icon={<Trash2 />} onClick={() => setRemoving(f)} />}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </PanelView>
  );
  const button = query.data?.canChange && <Button size="sm" icon={<Paperclip />} loading={busy} onClick={() => input.current?.click()}>Add files</Button>;
  return (
    <>
      <input ref={input} type="file" multiple hidden accept={ACCEPT} onChange={(e) => void add(e.target.files)} />
      {flush ? <div>{body}<div className="px-4 pb-3">{button}</div></div> : <Panel title={title} action={button} flush>{body}</Panel>}
      <ConfirmDialog open={!!removing} onOpenChange={() => setRemoving(null)} title={`Remove ${removing?.name}?`} body="The file is deleted and can’t be brought back." confirmLabel="Remove" danger success="File removed" onConfirm={async () => { await api.delete(`/files/${removing!.id}`); void query.refetch(); }} />
    </>
  );
}
