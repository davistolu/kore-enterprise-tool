import type { Control, FieldPath, FieldValues } from 'react-hook-form';
import { useController } from 'react-hook-form';
import { useId } from 'react';
import { X } from 'lucide-react';
import { FieldShell } from '@kore/ui/components/forms/fields';
import { type Option, Picker } from '@kore/ui/components/ui/picker';
import { colleagueSource } from '@/services/record-sources';

interface Props<T extends FieldValues> { control: Control<T>; name: FieldPath<T>; label: string; hint?: string; required?: boolean; source?: { key: string; load: (search: string) => Promise<Option[]> }; placeholder?: string }

/** Chooses several. Each choice shows as a name that can be taken off again. */
export function ManyField<T extends FieldValues>({ control, name, label, hint, required, source = colleagueSource, placeholder = 'Add a person' }: Props<T>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name });
  const chosen = (field.value ?? []) as Option[];
  return (
    <FieldShell id={id} label={label} hint={hint} required={required} error={fieldState.error?.message}>
      <Picker id={id} value={null} placeholder={placeholder} source={source} invalid={!!fieldState.error} onChange={(o) => o && !chosen.some((c) => c.id === o.id) && field.onChange([...chosen, o])} />
      {chosen.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {chosen.map((o) => (
            <li key={o.id} className="flex items-center gap-1 rounded-sm bg-brand-wash py-1 pr-1 pl-2 text-[13px]">
              {o.name}
              <button type="button" aria-label={`Remove ${o.name}`} onClick={() => field.onChange(chosen.filter((c) => c.id !== o.id))} className="rounded-sm p-0.5 text-muted hover:text-ink"><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
    </FieldShell>
  );
}
