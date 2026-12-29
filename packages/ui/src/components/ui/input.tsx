import { type ComponentProps, useState } from 'react';
import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import { cn } from '@kore/ui/lib/cn';

export const fieldStyles =
  'w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-brand focus:ring-3 focus:ring-brand/12 disabled:bg-sunken disabled:text-muted aria-invalid:border-danger aria-invalid:focus:ring-danger/12';

export const Input = ({ className, ...rest }: ComponentProps<'input'>) => <input className={cn(fieldStyles, 'h-9', className)} {...rest} />;
export const Textarea = ({ className, ...rest }: ComponentProps<'textarea'>) => <textarea className={cn(fieldStyles, 'min-h-20 py-2 leading-relaxed', className)} {...rest} />;

export function NativeSelect({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <div className="relative">
      <select className={cn(fieldStyles, 'h-9 cursor-pointer appearance-none pr-9', className)} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted" />
    </div>
  );
}

export function PasswordInput({ className, ...rest }: Omit<ComponentProps<'input'>, 'type'>) {
  const [visible, setVisible] = useState(false);
  const label = visible ? 'Hide password' : 'Show password';
  return (
    <div className="relative">
      <Input type={visible ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} className={cn('pr-10', className)} {...rest} />
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setVisible((v) => !v)} aria-label={label} title={label} className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted hover:text-ink">
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}
