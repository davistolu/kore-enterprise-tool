import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeftRight } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { FigureStrip } from '@kore/ui/components/data-display/details';
import { PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import type { Option } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { code, optionalAmount, optionalPick, optionalText, quantity, requiredPick, requiredText, toNumber } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { dayTime, money, number } from '@kore/ui/utils/format';
import { None, TitleCell } from '@/components/shared/cells';
import { RecordView } from '@/components/shared/record-view';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, labels, optionOf, textOrNull } from '@/lib/values';
import { employeeSource, recordSource } from '@/services/record-sources';
import type { Page as PageOf, RecordStatus, Ref } from '@/types/api';

interface Item { id: string; name: string; code: string; category: string | null; unit: string; lowAt: number; total: number; low: boolean; cost: number; value: number; stores: { id: string; name: string; quantity: number }[]; status?: RecordStatus }
interface Movement { id: string; kind: keyof typeof KINDS; quantity: number; after: number; unitCost: number | null; note: string | null; byName: string; createdAt: string; item: { id: string; name: string; unit: string }; store: Ref; employee: Ref | null; department: Ref | null }
const KINDS = { RECEIVED: 'Received', ISSUED: 'Given out', RETURNED: 'Returned', MOVED_OUT: 'Moved out', MOVED_IN: 'Moved in', COUNTED: 'Count corrected' };

const ACTIONS = { RECEIVED: 'Receive', ISSUED: 'Give out', RETURNED: 'Take back', MOVED: 'Move between stores', COUNTED: 'Correct a count' };
const movement = z.object({ kind: z.enum(['RECEIVED', 'ISSUED', 'RETURNED', 'MOVED', 'COUNTED']), item: requiredPick, store: requiredPick, toStore: optionalPick, quantity, unitCost: optionalAmount, employee: optionalPick, department: optionalPick, note: optionalText(300) })
  .refine((v) => v.kind !== 'MOVED' || (v.toStore && v.toStore.id !== v.store?.id), { path: ['toStore'], message: 'Choose another store.' })
  .refine((v) => v.kind !== 'ISSUED' || v.employee || v.department, { path: ['employee'], message: 'Choose a person or a department.' })
  .refine((v) => v.kind !== 'COUNTED' || v.note, { path: ['note'], message: 'Say why the count is different.' });
function MovementForm({ item, onClose }: { item?: Item; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(movement), defaultValues: { kind: 'RECEIVED' as keyof typeof ACTIONS, item: optionOf(item), store: null as Option | null, toStore: null as Option | null, quantity: '', unitCost: '', employee: null as Option | null, department: null as Option | null, note: '' } });
  const [kind, picked, store, employee] = useWatch({ control: form.control, name: ['kind', 'item', 'store', 'employee'] });
  const { data: now } = useQuery({ queryKey: ['stock', picked?.id], queryFn: () => api.get<Item>(`/stock/${picked!.id}`), enabled: !!picked });
  const there = store && now ? now.stores.find((s) => s.id === store.id)?.quantity ?? 0 : null;
  return (
    <FormDrawer
      open onClose={onClose} form={form} title="Record stock" saveLabel="Save" success="Stock updated" fieldNames={{ itemId: 'item', storeId: 'store', toStoreId: 'toStore', employeeId: 'employee', departmentId: 'department' }}
      onSave={(v) => api.post('/stock/movements', { kind: v.kind, itemId: idOf(v.item), storeId: idOf(v.store), toStoreId: v.kind === 'MOVED' ? idOf(v.toStore) : null, quantity: Number(v.quantity), unitCost: v.kind === 'RECEIVED' ? toNumber(v.unitCost) : null, employeeId: ['ISSUED', 'RETURNED'].includes(v.kind) ? idOf(v.employee) : null, departmentId: ['ISSUED', 'RETURNED'].includes(v.kind) && !v.employee ? idOf(v.department) : null, note: textOrNull(v.note) }).then(refresh)}
    >
      <SelectField control={form.control} name="kind" label="What happened" options={labels(ACTIONS)} />
      <PickerField control={form.control} name="item" label="Item" source={recordSource('stock-items')} required />
      <PickerField control={form.control} name="store" label={kind === 'MOVED' ? 'From store' : 'Store'} source={recordSource('stock-stores')} required className="half" />
      {kind === 'MOVED' && <PickerField control={form.control} name="toStore" label="To store" source={recordSource('stock-stores')} required className="half" />}
      <TextField control={form.control} name="quantity" label={kind === 'COUNTED' ? 'How many there really are' : 'How many'} hint={there === null ? undefined : `${number(there)} ${now!.unit} there now`} inputMode="decimal" required className="half" />
      {kind === 'RECEIVED' && <TextField control={form.control} name="unitCost" label="Price for one (₦)" inputMode="decimal" className="half" />}
      {(kind === 'ISSUED' || kind === 'RETURNED') && <><PickerField control={form.control} name="employee" label={kind === 'ISSUED' ? 'To' : 'From'} source={employeeSource} noneLabel="Nobody in particular" />{!employee && <PickerField control={form.control} name="department" label="Or a department" source={recordSource('departments')} noneLabel="None" />}</>}
      <TextAreaField control={form.control} name="note" label={kind === 'COUNTED' ? 'Why it’s different' : 'Note'} required={kind === 'COUNTED'} />
    </FormDrawer>
  );
}

const ITEMS: Column<Item>[] = [
  { id: 'name', header: 'Item', cell: (i) => <TitleCell to={`/stock/${i.id}`} title={i.name} detail={i.code} /> },
  { id: 'category', header: 'Category', cell: (i) => i.category ?? <None /> },
  { id: 'total', header: 'In stock', align: 'right', cell: (i) => <span className="font-medium">{number(i.total)} <span className="font-normal text-muted">{i.unit}</span></span> },
  { id: 'where', header: 'Where', cell: (i) => i.stores.filter((s) => s.quantity).map((s) => `${s.name} ${number(s.quantity)}`).join(', ') || <None>Nowhere</None> },
  { id: 'cost', header: 'Average price', align: 'right', cell: (i) => money(i.cost) },
  { id: 'value', header: 'Worth', align: 'right', cell: (i) => money(i.value) },
  { id: 'low', header: 'Level', cell: (i) => (i.total === 0 ? <Badge tone="danger">Run out</Badge> : i.low ? <Badge tone="warning">Running low</Badge> : <Badge tone="success">Enough</Badge>) },
];
export function StockPage() {
  const go = useNavigate();
  const can = useCan();
  const list = useListState('');
  const low = list.values.low === '1';
  const params = { storeId: list.values.store, category: list.values.category, low: low || undefined, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['stock', params], queryFn: () => api.get<PageOf<Item>>('/stock', params), placeholderData: keepPreviousData });
  const { data: sum } = useQuery({ queryKey: ['stock', 'summary'], queryFn: () => api.get<{ items: number; low: number; value: number; categories: string[] }>('/stock/summary') });
  const stores = useQuery({ queryKey: ['stock-stores', 'all'], queryFn: () => api.get<PageOf<Ref>>('/stock-stores', { status: 'ACTIVE', pageSize: 100 }) }).data?.data ?? [];
  const move = can('stock.move') && <Button variant="primary" icon={<ArrowLeftRight />} onClick={() => list.set({ new: '1' })}>Record stock</Button>;
  return (
    <Page title="Stock" description="Supplies kept in each store, and when to buy more." actions={<>{can('stock.manage') && <><Link to="/stock/items" className={buttonStyles()}>Items</Link><Link to="/stock/stores" className={buttonStyles()}>Stores</Link></>}{move}</>}>
      <div className="space-y-5">
        <FigureStrip items={[{ label: 'Items', value: sum?.items }, { label: 'Running low or run out', value: sum?.low }, { label: 'Worth in all', value: sum && money(sum.value) }]} />
        <DataTable name="stock" columns={ITEMS} query={query} list={list} noun={['item', 'items']} searchPlaceholder="Search name or code" filterKeys={['store', 'category', 'low']} onRowClick={(i) => void go(`/stock/${i.id}`)} filters={<><FilterSelect label="Store" value={list.values.store} onChange={(store) => list.set({ store })} options={stores.map((s) => ({ value: s.id, label: s.name }))} /><FilterSelect label="Category" value={list.values.category} onChange={(category) => list.set({ category })} options={(sum?.categories ?? []).map((c) => ({ value: c, label: c }))} /><Button aria-pressed={low} variant={low ? 'primary' : 'secondary'} onClick={() => list.set({ low: low ? null : '1' })}>Running low</Button></>} empty={{ title: 'No stock yet', body: 'Add items and a store first, then record what is there.' }} />
      </div>
      {can('stock.move') && list.values.new === '1' && <MovementForm onClose={() => list.set({ new: null })} />}
    </Page>
  );
}

const MOVEMENTS = (withItem: boolean): Column<Movement>[] => [
  { id: 'when', header: 'When', cell: (m) => dayTime(m.createdAt) },
  ...(withItem ? [{ id: 'item', header: 'Item', cell: (m: Movement) => <TitleCell to={`/stock/${m.item.id}`} title={m.item.name} /> }] : []),
  { id: 'kind', header: 'What', cell: (m) => KINDS[m.kind] },
  { id: 'quantity', header: 'Change', align: 'right', cell: (m) => <span className="font-medium">{m.quantity > 0 ? '+' : ''}{number(m.quantity)}</span> },
  { id: 'after', header: 'Then in store', align: 'right', cell: (m) => number(m.after) },
  { id: 'store', header: 'Store', cell: (m) => m.store.name },
  { id: 'who', header: 'For', cell: (m) => m.employee?.name ?? m.department?.name ?? <None>Nobody</None> },
  { id: 'note', header: 'Note', cell: (m) => m.note ?? <None /> },
  { id: 'by', header: 'Recorded by', cell: (m) => m.byName },
];
function Movements({ itemId, name }: { itemId?: string; name: string }) {
  const list = useListState('');
  const params = { itemId, kind: list.values.kind, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['stock', 'movements', params], queryFn: () => api.get<PageOf<Movement>>('/stock/movements', params), placeholderData: keepPreviousData });
  return <DataTable name={name} columns={MOVEMENTS(!itemId)} query={query} list={list} noun={['change', 'changes']} searchPlaceholder={itemId ? undefined : 'Search item'} filterKeys={['kind']} filters={<FilterSelect label="What" value={list.values.kind} onChange={(kind) => list.set({ kind })} options={labels(KINDS)} />} empty={{ title: 'Nothing recorded yet', body: 'Every change to stock is kept here.' }} />;
}
export const StockHistoryPage = () => <Page title="Stock history" description="Everything received, given out, moved and counted."><Movements name="stock-movements" /></Page>;

export function StockItemPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const [open, setOpen] = useState(false);
  const query = useQuery({ queryKey: ['stock', id], queryFn: () => api.get<Item>(`/stock/${id}`) });
  return (
    <RecordView query={query}>
      {(i) => (
        <Page title={i.name} description={[i.code, i.category].filter(Boolean).join(', ')} meta={i.low && <Badge tone={i.total === 0 ? 'danger' : 'warning'}>{i.total === 0 ? 'Run out' : 'Running low'}</Badge>} actions={can('stock.move') && i.status === 'ACTIVE' && <Button variant="primary" icon={<ArrowLeftRight />} onClick={() => setOpen(true)}>Record stock</Button>}>
          <div className="space-y-5">
            <FigureStrip items={[{ label: 'In stock', value: `${number(i.total)} ${i.unit}`, note: `Low at ${number(i.lowAt)}` }, { label: 'Average price', value: money(i.cost) }, { label: 'Worth in all', value: money(i.value) }]} />
            <Panel title="In each store" flush>{i.stores.length === 0 ? <p className="px-4 py-3 text-muted">None yet.</p> : <dl className="divide-y divide-line">{i.stores.map((s) => <div key={s.id} className="flex justify-between px-4 py-2.5"><dt>{s.name}</dt><dd className="font-medium tabular-nums">{number(s.quantity)} {i.unit}</dd></div>)}</dl>}</Panel>
            <Movements itemId={id} name="stock-item-movements" />
          </div>
          {open && <MovementForm item={i} onClose={() => setOpen(false)} />}
        </Page>
      )}
    </RecordView>
  );
}

interface ItemRecord { id: string; name: string; code: string; category: string | null; unit: string; lowAt: number | string; status: RecordStatus }
const item = z.object({ name: requiredText(), code, category: optionalText(60), unit: requiredText(20), lowAt: quantity });
function ItemForm({ record: r, open, onClose, onSaved }: FormProps<ItemRecord>) {
  const form = useForm({ resolver: zodResolver(item), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', category: r?.category ?? '', unit: r?.unit ?? '', lowAt: String(Number(r?.lowAt ?? 0)) } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={r ? 'Edit item' : 'Add an item'} saveLabel="Save item" success="Item saved" onSave={async (v) => { const body = { ...v, category: textOrNull(v.category), lowAt: Number(v.lowAt) }; await (r ? api.patch(`/stock-items/${r.id}`, body) : api.post('/stock-items', body)); onSaved(); }}>
      <TextField control={form.control} name="name" label="Name" placeholder="A4 paper" required className="half" />
      <TextField control={form.control} name="code" label="Short code" required className="half" />
      <TextField control={form.control} name="category" label="Category" placeholder="Stationery" className="half" />
      <TextField control={form.control} name="unit" label="Counted in" placeholder="ream" required className="half" />
      <TextField control={form.control} name="lowAt" label="Warn when there are this many or fewer" inputMode="decimal" required />
    </FormDrawer>
  );
}
export const StockItemsPage = () => <RecordList<ItemRecord> resource="stock-items" title="Stock items" description="What you keep in stock, and when to be warned." noun={['item', 'items']} columns={[{ id: 'name', header: 'Name', sort: 'name', cell: (r) => <span className="font-medium">{r.name}</span> }, { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code }, { id: 'category', header: 'Category', cell: (r) => r.category ?? <None /> }, { id: 'unit', header: 'Counted in', cell: (r) => r.unit }, { id: 'low', header: 'Warn at', align: 'right', cell: (r) => number(Number(r.lowAt)) }]} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="stock.manage" Form={ItemForm} emptyBody="Add one, such as A4 paper." noExport />;

interface Store { id: string; name: string; code: string; branch: Ref; status: RecordStatus }
const store = z.object({ name: requiredText(80), code, branch: requiredPick });
function StoreForm({ record: r, open, onClose, onSaved }: FormProps<Store>) {
  const form = useForm({ resolver: zodResolver(store), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', branch: optionOf(r?.branch) } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={r ? 'Edit store' : 'Add a store'} saveLabel="Save store" success="Store saved" fieldNames={{ branchId: 'branch' }} onSave={async (v) => { const body = { name: v.name, code: v.code, branchId: idOf(v.branch) }; await (r ? api.patch(`/stock-stores/${r.id}`, body) : api.post('/stock-stores', body)); onSaved(); }}>
      <TextField control={form.control} name="name" label="Name" required className="half" />
      <TextField control={form.control} name="code" label="Short code" required className="half" />
      <PickerField control={form.control} name="branch" label="Branch" source={recordSource('branches')} required />
    </FormDrawer>
  );
}
export const StockStoresPage = () => <RecordList<Store> resource="stock-stores" title="Stores" description="Rooms and cupboards where stock is kept." noun={['store', 'stores']} columns={[{ id: 'name', header: 'Name', sort: 'name', cell: (r) => <span className="font-medium">{r.name}</span> }, { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code }, { id: 'branch', header: 'Branch', cell: (r) => r.branch.name }]} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="stock.manage" Form={StoreForm} emptyBody="Add one before recording stock." noExport />;
