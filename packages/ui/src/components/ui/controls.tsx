import type { ComponentProps } from 'react';
import { Check, Minus } from 'lucide-react';
import { Checkbox as RCheckbox, Switch as RSwitch, Tooltip as RTooltip } from 'radix-ui';
import { cn } from '@kore/ui/lib/cn';

export function Checkbox({ className, ...rest }: ComponentProps<typeof RCheckbox.Root>) {
  return (
    <RCheckbox.Root className={cn('grid size-4 shrink-0 place-items-center rounded-sm border border-line-strong bg-surface text-white data-[state=checked]:border-brand data-[state=checked]:bg-brand data-[state=indeterminate]:border-brand data-[state=indeterminate]:bg-brand disabled:opacity-50', className)} {...rest}>
      <RCheckbox.Indicator>{rest.checked === 'indeterminate' ? <Minus className="size-3" strokeWidth={3} /> : <Check className="size-3" strokeWidth={3} />}</RCheckbox.Indicator>
    </RCheckbox.Root>
  );
}

export function Switch({ className, ...rest }: ComponentProps<typeof RSwitch.Root>) {
  return (
    <RSwitch.Root className={cn('relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors data-[state=checked]:bg-brand disabled:opacity-50', className)} {...rest}>
      <RSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white transition-transform data-[state=checked]:translate-x-[18px]" />
    </RSwitch.Root>
  );
}

export function Tip({ label, side = 'top', children }: { label: string; side?: 'top' | 'right' | 'bottom' | 'left'; children: React.ReactNode }) {
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content side={side} sideOffset={6} className="z-[70] max-w-64 rounded-md bg-ink px-2.5 py-1.5 text-xs text-white">
          {label}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
