import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { Dialog as RDialog } from 'radix-ui';
import { cn } from '@kore/ui/lib/cn';
import { Button } from './button';

interface OverlayProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

function Header({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
      <div className="min-w-0">
        <RDialog.Title className="text-base font-semibold">{title}</RDialog.Title>
        {description ? <RDialog.Description className="mt-0.5 text-[13px] text-muted">{description}</RDialog.Description> : <RDialog.Description className="sr-only">{title}</RDialog.Description>}
      </div>
      <RDialog.Close asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Close" icon={<X />} className="-mt-1 -mr-1.5" />
      </RDialog.Close>
    </header>
  );
}

const Backdrop = () => <RDialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />;

export function Dialog({ open, onOpenChange, title, description, children, footer, className }: OverlayProps) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <Backdrop />
        <RDialog.Content className={cn('fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg bg-surface shadow-pop outline-none', className)}>
          <Header title={title} description={description} />
          {children && <div className="min-h-0 overflow-y-auto px-5 py-4">{children}</div>}
          {footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

/** Slides in from the right. For quick create, edit and view, keeping the list in sight. */
export function Drawer({ open, onOpenChange, title, description, children, footer, className }: OverlayProps) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <Backdrop />
        <RDialog.Content className={cn('fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col bg-surface shadow-pop outline-none', className)}>
          <Header title={title} description={description} />
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
