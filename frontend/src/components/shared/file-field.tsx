import { useId, useRef } from 'react';
import { FileText, X } from 'lucide-react';
import { type Control, type FieldPath, type FieldValues, useController } from 'react-hook-form';
import { FieldShell } from '@kore/ui/components/forms/fields';
import { Button } from '@kore/ui/components/ui/button';
import { ACCEPT, fileSize } from './attachments';

export function FileField<T extends FieldValues>({ control, name, label, hint, accept = ACCEPT }: { control: Control<T>; name: FieldPath<T>; label: string; hint?: string; accept?: string }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { field, fieldState } = useController({ control, name });
  const file = field.value as File | null;
  const pick = (f?: File) => f && field.onChange(f);
  return (
    <FieldShell id={id} label={label} hint={hint ?? 'PDF, Word, Excel, PowerPoint, a picture or text.'} required error={fieldState.error?.message}>
      <input ref={input} id={id} type="file" accept={accept} className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }} className="flex min-h-14 items-center gap-3 rounded-md border border-dashed border-line-strong bg-sunken px-3 py-2">
        {file ? <><FileText className="size-4 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{file.name} <span className="text-[13px] text-muted">{fileSize(file.size)}</span></span><Button variant="ghost" size="icon-sm" aria-label="Remove file" icon={<X />} onClick={() => field.onChange(null)} /></> : <span className="flex-1 text-muted">Drop a file here, or choose one.</span>}
        <Button size="sm" onClick={() => input.current?.click()}>{file ? 'Change' : 'Choose file'}</Button>
      </div>
    </FieldShell>
  );
}
