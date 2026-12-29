import { type ReactNode, useEffect, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Download, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Button } from '@kore/ui/components/ui/button';
import { Checkbox } from '@kore/ui/components/ui/controls';
import { Skeleton } from '@kore/ui/components/ui/display';
import { Input, NativeSelect } from '@kore/ui/components/ui/input';
import { Menu, MenuCheck, MenuContent, MenuLabel, MenuTrigger } from '@kore/ui/components/ui/menu';
import { useDebounced } from '@kore/ui/hooks/use-debounced';
import type { ListState } from '@kore/ui/hooks/use-list-state';
import { cn } from '@kore/ui/lib/cn';
import { download, type Params } from '@kore/ui/services/api';
import { useUiStore } from '@kore/ui/stores/ui-store';
import type { Page } from '@kore/ui/types/api';
import { number, plural } from '@kore/ui/utils/format';

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Name the API sorts by. Leave out for columns that can't be sorted. */
  sort?: string;
  align?: 'right';
  /** The first column always shows. */
  hiddenByDefault?: boolean;
  className?: string;
}

interface Props<T> {
  /** Remembers this table's column choices. */
  name: string;
  columns: Column<T>[];
  query: UseQueryResult<Page<T>>;
  list: ListState;
  noun: [one: string, many: string];
  searchPlaceholder?: string;
  filters?: ReactNode;
  /** Filter names in the address bar, used by "Clear filters". */
  filterKeys?: string[];
  onRowClick?: (row: T) => void;
  rowActions?: (row: T) => ReactNode;
  bulkActions?: (rows: T[], clear: () => void) => ReactNode;
  exportTo?: { path: string; params?: Params };
  empty: { title: string; body?: string; action?: ReactNode };
}

const PAGE_SIZES = [25, 50, 100];
const NONE: string[] = [];

function SearchBox({ list, placeholder }: { list: ListState; placeholder: string }) {
  const [text, setText] = useState(list.search);
  const settled = useDebounced(text.trim(), 300);
  const { set, search } = list;
  // Follows changes made elsewhere, such as "Clear filters" or the Back button.
  useEffect(() => setText(search), [search]);
  useEffect(() => {
    if (settled !== search && settled === text.trim()) set({ search: settled });
    // Only typing should trigger this, not a change to the address bar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={80} className="pr-8 pl-9" />
      {text && <button type="button" aria-label="Clear search" onClick={() => { setText(''); set({ search: null }); }} className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-muted hover:text-ink"><X className="size-3.5" /></button>}
    </div>
  );
}

function ExportButton({ path, params }: { path: string; params?: Params }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await download(path, params);
      toast.success('Download ready');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The download failed.');
    } finally {
      setBusy(false);
    }
  };
  return <Button onClick={run} loading={busy} icon={<Download />}>Export</Button>;
}

export function DataTable<T extends { id: string }>({ name, columns, query, list, noun, searchPlaceholder, filters, filterKeys = NONE, onRowClick, rowActions, bulkActions, exportTo, empty }: Props<T>) {
  const defaults = columns.filter((c) => c.hiddenByDefault).map((c) => c.id);
  const hidden = useUiStore((s) => s.hiddenColumns[name]) ?? defaults;
  const setHidden = useUiStore((s) => s.setHiddenColumns);
  const visible = columns.filter((c, i) => i === 0 || !hidden.includes(c.id));

  const [selected, setSelected] = useState<string[]>([]);
  const rows = query.data?.data;
  const chosen = rows?.filter((r) => selected.includes(r.id)) ?? [];
  const meta = query.data?.meta;
  const filtered = Boolean(list.search) || filterKeys.some((k) => list.values[k]);
  const [sortKey, sortDir] = list.sort.split(':');

  // A page that no longer exists, for example after archiving its last row.
  const { set, page } = list;
  useEffect(() => {
    if (meta && page > meta.totalPages) set({ page: meta.totalPages });
  }, [meta, page, set]);

  const span = visible.length + (bulkActions ? 1 : 0) + (rowActions ? 1 : 0);
  return (
    <div className="rounded-lg border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        {searchPlaceholder && <SearchBox list={list} placeholder={searchPlaceholder} />}
        {filters}
        {filtered && <Button variant="ghost" onClick={() => list.set(Object.fromEntries(['search', ...filterKeys].map((k) => [k, null])))}>Clear filters</Button>}
        <div className="ml-auto flex gap-2">
          <Menu>
            <MenuTrigger asChild><Button icon={<Columns3 />}>Columns</Button></MenuTrigger>
            <MenuContent>
              <MenuLabel>Show these columns</MenuLabel>
              {columns.slice(1).map((c) => (
                <MenuCheck key={c.id} checked={!hidden.includes(c.id)} onCheckedChange={(on) => setHidden(name, on ? hidden.filter((h) => h !== c.id) : [...hidden, c.id])}>{c.header}</MenuCheck>
              ))}
            </MenuContent>
          </Menu>
          {exportTo && <ExportButton {...exportTo} />}
        </div>
      </div>

      {bulkActions && chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-brand-wash px-4 py-2">
          <span className="font-medium">{plural(chosen.length, noun[0], noun[1])} selected</span>
          {bulkActions(chosen, () => setSelected([]))}
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear selection</Button>
        </div>
      )}

      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-line bg-sunken text-left text-[13px] text-muted">
                {bulkActions && (
                  <th className="w-10 pl-4">
                    <Checkbox aria-label="Select all on this page" checked={Boolean(rows?.length) && chosen.length === rows?.length ? true : chosen.length ? 'indeterminate' : false} onCheckedChange={(on) => setSelected(on === true ? (rows ?? []).map((r) => r.id) : [])} />
                  </th>
                )}
                {visible.map((c) => {
                  const active = c.sort === sortKey;
                  return (
                    <th key={c.id} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined} className={cn('px-4 py-2.5 font-medium whitespace-nowrap', c.align === 'right' && 'text-right')}>
                      {c.sort ? (
                        <button type="button" onClick={() => list.set({ sort: `${c.sort}:${active && sortDir === 'asc' ? 'desc' : 'asc'}` })} className={cn('inline-flex items-center gap-1 hover:text-ink', active && 'text-ink')}>
                          {c.header}
                          {active && (sortDir === 'asc' ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />)}
                        </button>
                      ) : c.header}
                    </th>
                  );
                })}
                {rowActions && <th className="w-12"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody className={cn(query.isPlaceholderData && 'opacity-60')}>
              {query.isPending && Array.from({ length: 8 }, (_, i) => (
                <tr key={i} className="border-b border-line last:border-0">
                  {Array.from({ length: span }, (_, j) => <td key={j} className="px-4 py-3.5"><Skeleton className={j === 0 ? 'h-4 w-40' : 'h-4 w-24'} /></td>)}
                </tr>
              ))}
              {rows?.map((r) => (
                <tr key={r.id} onClick={onRowClick && (() => onRowClick(r))} className={cn('border-b border-line last:border-0', onRowClick && 'cursor-pointer hover:bg-sunken', selected.includes(r.id) && 'bg-brand-wash')}>
                  {bulkActions && (
                    <td className="w-10 pl-4" onClick={(e) => e.stopPropagation()}>
                      <Checkbox aria-label="Select this row" checked={selected.includes(r.id)} onCheckedChange={(on) => setSelected((s) => (on === true ? [...s, r.id] : s.filter((x) => x !== r.id)))} />
                    </td>
                  )}
                  {visible.map((c) => <td key={c.id} className={cn('px-4 py-2.5', c.align === 'right' && 'text-right', c.className)}>{c.cell(r) || <span className="text-muted">Not set</span>}</td>)}
                  {rowActions && <td className="pr-2 text-right" onClick={(e) => e.stopPropagation()}>{rowActions(r)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {rows?.length === 0 && (filtered ? <EmptyState title="Nothing matches" body="Try a different search, or clear the filters." /> : <EmptyState {...empty} />)}
        </div>
      )}

      {meta && meta.total > 0 && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-[13px] text-muted">
          <span>{number((meta.page - 1) * meta.pageSize + 1)} to {number(Math.min(meta.page * meta.pageSize, meta.total))} of {plural(meta.total, noun[0], noun[1])}</span>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2">Rows <NativeSelect value={list.pageSize} onChange={(e) => list.set({ pageSize: e.target.value })} className="h-8 w-20 text-[13px]">{PAGE_SIZES.map((n) => <option key={n}>{n}</option>)}</NativeSelect></label>
            <Button size="icon-sm" variant="ghost" aria-label="Previous page" disabled={meta.page <= 1} onClick={() => list.set({ page: meta.page - 1 })} icon={<ChevronLeft />} />
            <span>Page {meta.page} of {meta.totalPages}</span>
            <Button size="icon-sm" variant="ghost" aria-label="Next page" disabled={meta.page >= meta.totalPages} onClick={() => list.set({ page: meta.page + 1 })} icon={<ChevronRight />} />
          </div>
        </footer>
      )}
    </div>
  );
}

export function FilterSelect({ label, value, onChange, options }: { label: string; value: string | undefined; onChange: (v: string | null) => void; options: { value: string; label: string }[] }) {
  return (
    <NativeSelect aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className="w-auto max-w-56">
      <option value="">{label}: any</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </NativeSelect>
  );
}
