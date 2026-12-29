import type { ComponentProps, ReactNode } from 'react';
import { Tabs as T } from 'radix-ui';
import { cn } from '@kore/ui/lib/cn';
import { initials } from '@kore/ui/utils/format';

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';
const TONES: Record<Tone, string> = {
  neutral: 'bg-ink/6 text-ink-soft',
  success: 'bg-success-wash text-success',
  warning: 'bg-warning-wash text-warning',
  danger: 'bg-danger-wash text-danger',
  info: 'bg-info-wash text-info',
};

export const Badge = ({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) => (
  <span className={cn('inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', TONES[tone], className)}>{children}</span>
);

export const Skeleton = ({ className }: { className?: string }) => (
  <div aria-hidden className={cn('relative overflow-hidden rounded-sm bg-ink/6 before:absolute before:inset-0 before:-translate-x-full before:animate-shimmer before:bg-linear-to-r before:from-transparent before:via-white/60 before:to-transparent', className)} />
);

export function Avatar({ name, src, size = 32 }: { name: string; src?: string | null; size?: number }) {
  const box = { width: size, height: size };
  if (src) return <img src={src} alt="" className="shrink-0 rounded-full object-cover" style={box} />;
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-gold-wash font-semibold text-warning" style={{ ...box, fontSize: size * 0.38 }}>
      {initials(name)}
    </span>
  );
}

/** A plain bordered area. Sections on a page are separated by lines and space, not by shadows. */
export function Panel({ title, description, action, children, className, flush }: { title?: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cn('min-w-0 rounded-lg border border-line bg-surface', className)}>
      {title && (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <div>
            <h2 className="text-[15px] font-semibold">{title}</h2>
            {description && <p className="text-[13px] text-muted">{description}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

export const Tabs = T.Root;
export const TabList = ({ className, ...rest }: ComponentProps<typeof T.List>) => <T.List className={cn('flex gap-6 overflow-x-auto overflow-y-hidden border-b border-line', className)} {...rest} />;
export const Tab = ({ className, ...rest }: ComponentProps<typeof T.Trigger>) => (
  <T.Trigger className={cn('-mb-px border-b-2 border-transparent py-2.5 text-sm font-medium whitespace-nowrap text-muted hover:text-ink data-[state=active]:border-brand data-[state=active]:text-ink', className)} {...rest} />
);
export const TabPanel = ({ className, ...rest }: ComponentProps<typeof T.Content>) => <T.Content className={cn('pt-5 outline-none', className)} {...rest} />;
