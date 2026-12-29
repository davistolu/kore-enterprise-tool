import type { ReactNode } from 'react';
import { Skeleton } from '@kore/ui/components/ui/display';

/** A plain table for the short lists an office has. */
export function Table<T>({ head, rows, row, empty, columns = head.length }: { head: string[]; rows: T[] | undefined; row: (r: T) => ReactNode; empty: ReactNode; columns?: number }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full [&_td]:px-4 [&_td]:py-2.5">
        <thead><tr className="border-b border-line bg-sunken text-left text-[13px] text-muted">{head.map((h, i) => <th key={i} className="px-4 py-2.5 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">
          {!rows && Array.from({ length: 6 }, (_, i) => <tr key={i}>{Array.from({ length: columns }, (_, j) => <td key={j}><Skeleton className="h-4 w-24" /></td>)}</tr>)}
          {rows?.map(row)}
        </tbody>
      </table>
      {rows?.length === 0 && empty}
    </div>
  );
}
export const Search = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
  <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} maxLength={80} className="h-9 w-full rounded-md border border-line-strong bg-surface px-3 sm:w-72" />
);
