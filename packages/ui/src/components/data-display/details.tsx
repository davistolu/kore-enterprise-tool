import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@kore/ui/lib/cn';
import { ago, dayTime, number } from '@kore/ui/utils/format';
import { Avatar, Skeleton } from '@kore/ui/components/ui/display';

/** Label and value pairs. */
export function DetailList({ items, className }: { items: [label: string, value: ReactNode][]; className?: string }) {
  return (
    <dl className={cn('grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3', className)}>
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-[13px] text-muted">{label}</dt>
          <dd className="mt-0.5 break-words">{value || <span className="text-muted">Not set</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Figures in one ruled strip instead of separate boxes. */
export function FigureStrip({ items }: { items: { label: string; value: number | string | undefined; note?: ReactNode; to?: string }[] }) {
  return (
    <div className="flex flex-wrap overflow-hidden rounded-lg border border-line bg-surface">
      {items.map((f) => (
        <div key={f.label} className="relative -ml-px min-w-36 flex-1 border-l border-line px-4 py-3.5">
          <div className="text-[13px] text-muted">{f.to ? <Link to={f.to} className="after:absolute after:inset-0 hover:text-brand hover:underline">{f.label}</Link> : f.label}</div>
          {f.value === undefined ? <Skeleton className="mt-1.5 h-7 w-14" /> : <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{typeof f.value === 'number' ? number(f.value) : f.value}</div>}
          {f.note && <div className="text-[13px] text-muted">{f.note}</div>}
        </div>
      ))}
    </div>
  );
}

export interface TimelineEntry {
  id: string;
  who: string;
  what: string;
  when: string;
  changes?: { field: string; from: string | null; to: string | null }[] | null;
}

export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  return (
    <ol className="divide-y divide-line">
      {entries.map((e) => (
        <li key={e.id} className="flex gap-3 px-4 py-3">
          <Avatar name={e.who} size={28} />
          <div className="min-w-0 flex-1">
            <p><span className="font-medium">{e.who}</span> <span className="text-ink-soft">{e.what.charAt(0).toLowerCase() + e.what.slice(1)}</span></p>
            {e.changes && e.changes.length > 0 && <ChangeList changes={e.changes} />}
            <time dateTime={e.when} title={dayTime(e.when)} className="text-[13px] text-muted">{ago(e.when)}</time>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ChangeList({ changes }: { changes: NonNullable<TimelineEntry['changes']> }) {
  return (
    <ul className="my-1 space-y-0.5 text-[13px]">
      {changes.map((c) => (
        <li key={c.field}>
          <span className="text-muted">{c.field}: </span>
          {c.from !== null && <><span className="line-through decoration-muted/60">{c.from}</span> <span className="text-muted">to</span> </>}
          <span>{c.to ?? 'empty'}</span>
        </li>
      ))}
    </ul>
  );
}
