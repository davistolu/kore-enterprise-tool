import { type ComponentProps, type ReactNode, useId } from 'react';
import { type Control, Controller, type FieldPath, type FieldValues, useController } from 'react-hook-form';
import { Switch } from '@kore/ui/components/ui/controls';
import { DatePicker } from '@kore/ui/components/ui/date-picker';
import { Input, NativeSelect, PasswordInput, Textarea } from '@kore/ui/components/ui/input';
import { type Option, Picker } from '@kore/ui/components/ui/picker';

interface Common<T extends FieldValues> {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  hint?: ReactNode;
  required?: boolean;
  className?: string;
}

/** Label, help text and error around any control, linked together for screen readers. */
export function FieldShell({ id, label, hint, error, required, className, children }: { id: string; label: string; hint?: ReactNode; error?: string; required?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium">
        {label} {required && <span className="text-danger" title="Required">*</span>}
      </label>
      {children}
      {error ? <p id={`${id}-note`} role="alert" className="mt-1 text-[13px] text-danger">{error}</p> : hint ? <p id={`${id}-note`} className="mt-1 text-[13px] text-muted">{hint}</p> : null}
    </div>
  );
}

function useField<T extends FieldValues>({ control, name, hint }: Pick<Common<T>, 'control' | 'name' | 'hint'>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name });
  const error = fieldState.error?.message;
  return { id, field, error, aria: { id, 'aria-invalid': Boolean(error), 'aria-describedby': error || hint ? `${id}-note` : undefined } };
}

type InputProps = Pick<ComponentProps<'input'>, 'type' | 'placeholder' | 'autoComplete' | 'inputMode' | 'maxLength' | 'autoFocus' | 'disabled'>;

export function TextField<T extends FieldValues>({ control, name, label, hint, required, className, type, ...rest }: Common<T> & InputProps) {
  const { field, error, aria } = useField({ control, name, hint });
  const props = { ...field, value: field.value ?? '', ...aria, ...rest };
  return (
    <FieldShell id={aria.id} {...{ label, hint, error, required, className }}>
      {type === 'password' ? <PasswordInput {...props} /> : <Input type={type} {...props} />}
    </FieldShell>
  );
}

export function TextAreaField<T extends FieldValues>({ control, name, label, hint, required, className, ...rest }: Common<T> & Pick<ComponentProps<'textarea'>, 'placeholder' | 'rows' | 'maxLength'>) {
  const { field, error, aria } = useField({ control, name, hint });
  return (
    <FieldShell id={aria.id} {...{ label, hint, error, required, className }}>
      <Textarea {...field} value={field.value ?? ''} {...aria} {...rest} />
    </FieldShell>
  );
}

export function SelectField<T extends FieldValues>({ control, name, label, hint, required, className, options, placeholder }: Common<T> & { options: { value: string; label: string }[]; placeholder?: string }) {
  const { field, error, aria } = useField({ control, name, hint });
  return (
    <FieldShell id={aria.id} {...{ label, hint, error, required, className }}>
      <NativeSelect {...field} value={field.value ?? ''} {...aria}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </NativeSelect>
    </FieldShell>
  );
}

export function DateField<T extends FieldValues>({ control, name, label, hint, required, className, min, max }: Common<T> & { min?: string; max?: string }) {
  const { field, error, aria } = useField({ control, name, hint });
  return (
    <FieldShell id={aria.id} {...{ label, hint, error, required, className }}>
      <DatePicker id={aria.id} value={field.value} onChange={field.onChange} invalid={Boolean(error)} min={min} max={max} />
    </FieldShell>
  );
}

/** Stores the whole option, so the name shows straight away when editing. Send its `id` to the API. */
export function PickerField<T extends FieldValues>({ control, name, label, hint, required, className, source, placeholder, noneLabel, disabled }: Common<T> & Pick<ComponentProps<typeof Picker>, 'source' | 'placeholder' | 'noneLabel' | 'disabled'>) {
  const { field, error, aria } = useField({ control, name, hint });
  return (
    <FieldShell id={aria.id} {...{ label, hint, error, required, className }}>
      <Picker id={aria.id} value={(field.value as Option | null) ?? null} onChange={field.onChange} invalid={Boolean(error)} {...{ source, placeholder, noneLabel, disabled }} />
    </FieldShell>
  );
}

export function SwitchField<T extends FieldValues>({ control, name, label, hint, className }: Common<T>) {
  const id = useId();
  return (
    <Controller
      control={control} name={name}
      render={({ field }) => (
        <div className={className}>
          <div className="flex items-start justify-between gap-4 rounded-md border border-line px-3 py-2.5">
            <label htmlFor={id} className="cursor-pointer">
              <span className="block text-[13px] font-medium">{label}</span>
              {hint && <span className="block text-[13px] text-muted">{hint}</span>}
            </label>
            <Switch id={id} checked={Boolean(field.value)} onCheckedChange={field.onChange} />
          </div>
        </div>
      )}
    />
  );
}
