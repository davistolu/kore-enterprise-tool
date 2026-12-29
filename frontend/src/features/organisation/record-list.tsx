import { type ComponentType, type ReactNode, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Ellipsis, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@kore/ui/components/ui/menu';
import { type ListState, useListState } from '@kore/ui/hooks/use-list-state';
import { useCan } from '@/hooks/use-session';
import { api, type Params } from '@kore/ui/services/api';
import type { Page as PageOf, RecordStatus } from '@/types/api';
import type { Permission } from '@/types/permissions';
import { plural } from '@kore/ui/utils/format';

export interface FormProps<T> {
  /** Null when adding a new one. */
  record: T | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

interface Props<T> {
  resource: string;
  title: string;
  description: string;
  noun: [one: string, many: string];
  columns: Column<T>[];
  nameOf: (row: T) => string;
  defaultSort: string;
  managePermission: Permission;
  Form: ComponentType<FormProps<T>>;
  filters?: (list: ListState) => ReactNode;
  filterKeys?: string[];
  /** Added to every request, such as the branch chosen at the top of the page. */
  scope?: Params;
  emptyBody: string;
  /** For lists the API can't download. */
  noExport?: boolean;
  /** Opens the record instead of its form. The form is then reached from the row's menu. */
  onOpen?: (row: T) => void;
  children?: ReactNode;
}

/** List, search, add, edit, archive and restore. Shared by every part of the organisation. */
export function RecordList<T extends { id: string; status: RecordStatus }>({ resource, title, description, noun, columns, nameOf, defaultSort, managePermission, Form, filters, filterKeys = [], scope, emptyBody, noExport, onOpen, children }: Props<T>) {
  const can = useCan();
  const client = useQueryClient();
  const list = useListState(defaultSort);
  const manage = can(managePermission);
  const adding = manage && list.values.new === '1';
  const [editing, setEditing] = useState<T | null>(null);
  const [archiving, setArchiving] = useState<T[]>([]);

  const picked = { search: list.search, status: list.values.status, ...Object.fromEntries(filterKeys.map((k) => [k, list.values[k]])) };
  const params = { ...scope, ...Object.fromEntries(Object.entries(picked).filter(([, v]) => v)) };
  const all = { ...params, page: list.page, pageSize: list.pageSize, sort: list.sort };
  const query = useQuery({ queryKey: [resource, 'list', all], queryFn: () => api.get<PageOf<T>>(`/${resource}`, all), placeholderData: keepPreviousData });

  // Counts and names appear on other organisation pages too, so everything refreshes together.
  const refresh = () => void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });

  const restore = async (row: T) => {
    try {
      await api.post(`/${resource}/${row.id}/restore`);
      toast.success(`${nameOf(row)} restored`);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  /** One at a time, so each one either works or explains itself. */
  const archive = async () => {
    const failed: T[] = [];
    let reason = '';
    for (const row of archiving) {
      try {
        await api.post(`/${resource}/${row.id}/archive`);
      } catch (e) {
        failed.push(row);
        reason ||= `${nameOf(row)}: ${(e as Error).message}`;
      }
    }
    refresh();
    const done = archiving.length - failed.length;
    if (done) toast.success(`${plural(done, noun[0], noun[1])} archived`);
    if (failed.length) {
      setArchiving(failed);
      throw new Error(failed.length === 1 ? reason : `${failed.length} could not be archived. ${reason}`);
    }
  };

  const statusColumn: Column<T> = { id: 'status', header: 'Status', cell: (r) => <Badge tone={r.status === 'ACTIVE' ? 'success' : 'neutral'}>{r.status === 'ACTIVE' ? 'Active' : 'Archived'}</Badge> };
  const add = <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Add {noun[0]}</Button>;
  return (
    <Page title={title} description={description} actions={manage && add}>
      <DataTable
        name={resource} columns={[...columns, statusColumn]} query={query} list={list} noun={noun} searchPlaceholder={`Search ${noun[1]}`}
        filterKeys={['status', ...filterKeys]}
        filters={<>{filters?.(list)}<FilterSelect label="Status" value={list.values.status} onChange={(v) => list.set({ status: v })} options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'ARCHIVED', label: 'Archived' }]} /></>}
        onRowClick={onOpen ?? (manage ? (r) => (r.status === 'ACTIVE' ? setEditing(r) : toast.info(`Restore ${nameOf(r)} before editing it.`)) : undefined)}
        rowActions={manage ? (r) => (
          <Menu>
            <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${nameOf(r)}`} icon={<Ellipsis />} /></MenuTrigger>
            <MenuContent>
              {r.status === 'ACTIVE' ? <><MenuItem onSelect={() => setEditing(r)}><Pencil /> Edit</MenuItem><MenuItem danger onSelect={() => setArchiving([r])}><Archive /> Archive</MenuItem></> : <MenuItem onSelect={() => void restore(r)}><ArchiveRestore /> Restore</MenuItem>}
            </MenuContent>
          </Menu>
        ) : undefined}
        bulkActions={manage ? (rows) => {
          const active = rows.filter((r) => r.status === 'ACTIVE');
          return <Button size="sm" icon={<Archive />} disabled={!active.length} onClick={() => setArchiving(active)}>Archive</Button>;
        } : undefined}
        exportTo={!noExport && can('organisation.export') ? { path: `/${resource}/export`, params } : undefined}
        empty={{ title: `No ${noun[1]} yet`, body: emptyBody, action: manage && add }}
      />
      {children}
      {/* Keyed so the form starts fresh for each record. */}
      {manage && <Form key={editing?.id ?? `new-${adding}`} record={editing} open={adding || Boolean(editing)} onClose={() => { setEditing(null); if (adding) list.set({ new: null }); }} onSaved={refresh} />}
      <ConfirmDialog
        open={archiving.length > 0} onOpenChange={(o) => !o && setArchiving([])} danger confirmLabel="Archive" onConfirm={archive}
        title={archiving.length === 1 ? `Archive ${nameOf(archiving[0])}?` : `Archive ${plural(archiving.length, noun[0], noun[1])}?`}
        body="It will no longer be offered in forms. Its history stays, and you can restore it later."
      />
    </Page>
  );
}
