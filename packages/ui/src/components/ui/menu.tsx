import type { ComponentProps, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { DropdownMenu as M, Popover as P } from 'radix-ui';
import { cn } from '@kore/ui/lib/cn';

const panel = 'z-[60] rounded-lg border border-line bg-surface shadow-pop outline-none';
const row = 'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none select-none data-[highlighted]:bg-sunken data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted';

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;

export function MenuContent({ className, align = 'end', ...rest }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={6} className={cn(panel, 'min-w-48 p-1', className)} {...rest} />
    </M.Portal>
  );
}
export const MenuItem = ({ className, danger, ...rest }: ComponentProps<typeof M.Item> & { danger?: boolean }) => <M.Item className={cn(row, danger && 'text-danger [&_svg]:text-danger', className)} {...rest} />;
export const MenuLabel = ({ children }: { children: ReactNode }) => <M.Label className="px-2.5 pt-2 pb-1 text-xs text-muted">{children}</M.Label>;
export const MenuLine = () => <M.Separator className="my-1 h-px bg-line" />;

export function MenuCheck({ children, ...rest }: ComponentProps<typeof M.CheckboxItem>) {
  return (
    <M.CheckboxItem className={cn(row, 'justify-between')} onSelect={(e) => e.preventDefault()} {...rest}>
      {children}
      <M.ItemIndicator>
        <Check className="text-brand!" />
      </M.ItemIndicator>
    </M.CheckboxItem>
  );
}

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export function PopoverContent({ className, align = 'end', ...rest }: ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content align={align} sideOffset={6} className={cn(panel, className)} {...rest} />
    </P.Portal>
  );
}
