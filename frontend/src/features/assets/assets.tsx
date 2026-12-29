import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, Pencil, Plus } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { DateField, PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@kore/ui/components/ui/menu';
import type { Option } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { code, optionalAmount, optionalDay, optionalPick, optionalText, requiredPick, requiredText, toNumber } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ago, day, money } from '@kore/ui/utils/format';
import { Attachments } from '@/components/shared/attachments';
import { None, TitleCell } from '@/components/shared/cells';
import { RecordView } from '@/components/shared/record-view';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { useOpenNew } from '@/hooks/use-open-new';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, labels, optionOf, textOrNull, today } from '@/lib/values';
import { employeeSource, recordSource } from '@/services/record-sources';
import type { Page as PageOf, RecordStatus, Ref } from '@/types/api';
import { type Asset, ASSET_STATUS, type AssetRecord, CONDITIONS } from './types';

const holder = (a: Asset) => a.employee?.name ?? a.department?.name;
export const ASSET_COLUMNS: Column<Asset>[] = [
  { id: 'name', header: 'Asset', sort: 'name', cell: (a) => <TitleCell to={`/assets/${a.id}`} title={a.name} detail={[a.tag, a.serial].filter(Boolean).join(', ')} /> },
  { id: 'category', header: 'Category', cell: (a) => a.category.name },
  { id: 'holder', header: 'With', cell: (a) => holder(a) ?? <None>Nobody</None> },
  { id: 'branch', header: 'Where', cell: (a) => [a.branch.name, a.location?.name].filter(Boolean).join(', ') },
  { id: 'condition', header: 'Condition', cell: (a) => CONDITIONS[a.condition as keyof typeof CONDITIONS] },
  { id: 'warranty', header: 'Warranty until', hiddenByDefault: true, cell: (a) => (a.warrantyUntil ? day(a.warrantyUntil) : <None />) },
  { id: 'status', header: 'Status', cell: (a) => <Badge tone={ASSET_STATUS[a.status].tone}>{ASSET_STATUS[a.status].label}</Badge> },
];

const schema = z.object({ name: requiredText(), category: requiredPick, serial: optionalText(80), vendor: optionalPick, boughtOn: optionalDay, value: optionalAmount, warrantyUntil: optionalDay, condition: z.string(), branch: requiredPick, location: optionalPick, note: optionalText(500) });
function AssetForm({ record: a, onClose, onAdded }: { record: AssetRecord | null; onClose: () => void; onAdded?: (id: string) => void }) {
  const refresh = useRefresh();
  const suppliers = useCan()('vendors.view');
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: a?.name ?? '', category: optionOf(a?.category), serial: a?.serial ?? '', vendor: optionOf(a?.vendor), boughtOn: a?.boughtOn ?? '', value: a?.value ? String(a.value) : '', warrantyUntil: a?.warrantyUntil ?? '', condition: a?.condition ?? 'NEW', branch: optionOf(a?.branch), location: optionOf(a?.location), note: a?.note ?? '' } });
  const branch = useWatch({ control: form.control, name: 'branch' });
  return (
    <FormDrawer open onClose={onClose} form={form} title={a ? 'Edit asset' : 'Add an asset'} description={a ? undefined : 'It gets its own number, to write on a label.'} saveLabel="Save asset" success="Asset saved" fieldNames={{ categoryId: 'category', vendorId: 'vendor', branchId: 'branch', locationId: 'location' }} onSave={async (v) => { const body = { name: v.name, categoryId: idOf(v.category), serial: textOrNull(v.serial), ...(suppliers && { vendorId: idOf(v.vendor) }), boughtOn: v.boughtOn || null, value: toNumber(v.value), warrantyUntil: v.warrantyUntil || null, condition: v.condition, branchId: idOf(v.branch), locationId: idOf(v.location), note: textOrNull(v.note) }; if (a) await api.patch(`/assets/${a.id}`, body); else onAdded?.((await api.post<{ id: string }>('/assets', body)).id); refresh(); }}>
      <TextField control={form.control} name="name" label="Name" placeholder="Dell Latitude 5440" required />
      <PickerField control={form.control} name="category" label="Category" source={recordSource('asset-categories')} required className="half" />
      <TextField control={form.control} name="serial" label="Serial number" className="half" />
      <PickerField control={form.control} name="branch" label="Branch" source={recordSource('branches')} required className="half" />
      <PickerField control={form.control} name="location" label="Place" source={recordSource('locations', branch ? { branchId: branch.id } : {})} noneLabel="Not set" className="half" />
      <SelectField control={form.control} name="condition" label="Condition" options={labels(CONDITIONS)} className="half" />
      <TextField control={form.control} name="value" label="What it cost (₦)" inputMode="decimal" className="half" />
      <DateField control={form.control} name="boughtOn" label="Bought on" max={today()} className="half" />
      <DateField control={form.control} name="warrantyUntil" label="Warranty until" className="half" />
      {suppliers && <PickerField control={form.control} name="vendor" label="Supplier" source={recordSource('vendors')} noneLabel="Not set" />}
      <TextAreaField control={form.control} name="note" label="Note" />
    </FormDrawer>
  );
}

export function AssetsPage() {
  const go = useNavigate();
  const openNew = useOpenNew();
  const can = useCan();
  const list = useListState('tag:desc');
  const filters = { status: list.values.status, categoryId: list.values.category, search: list.search };
  const params = { ...filters, sort: list.sort, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['assets', params], queryFn: () => api.get<PageOf<Asset>>('/assets', params), placeholderData: keepPreviousData });
  const categories = useQuery({ queryKey: ['asset-categories', 'all'], queryFn: () => api.get<PageOf<Ref>>('/asset-categories', { pageSize: 100 }) }).data?.data ?? [];
  const manage = can('assets.manage');
  const add = manage && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Add asset</Button>;
  return (
    <Page title="Assets" description="Laptops, furniture, tools and anything else the company owns." actions={<>{manage && <Link to="/assets/categories" className={buttonStyles()}>Categories</Link>}{add}</>}>
      <DataTable name="assets" columns={ASSET_COLUMNS} query={query} list={list} noun={['asset', 'assets']} searchPlaceholder="Search name, number or person" filterKeys={['status', 'category']} onRowClick={(a) => void go(`/assets/${a.id}`)} filters={<><FilterSelect label="Status" value={list.values.status} onChange={(status) => list.set({ status })} options={labels(ASSET_STATUS)} /><FilterSelect label="Category" value={list.values.category} onChange={(category) => list.set({ category })} options={categories.map((c) => ({ value: c.id, label: c.name }))} /></>} exportTo={manage ? { path: '/assets/export', params: filters } : undefined} empty={{ title: 'No assets yet', body: manage ? 'Add what the company owns, then record who has it.' : 'Anything given to you appears here.', action: add }} />
      {manage && list.values.new === '1' && <AssetForm record={null} onClose={() => list.set({ new: null })} onAdded={(id) => openNew(`/assets/${id}`)} />}
    </Page>
  );
}

const give = z.object({ employee: optionalPick, department: optionalPick, note: optionalText(300) }).refine((v) => v.employee || v.department, { path: ['employee'], message: 'Choose a person or a department.' });
function GiveForm({ asset: a, onClose }: { asset: AssetRecord; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(give), defaultValues: { employee: null as Option | null, department: null as Option | null, note: '' } });
  const person = useWatch({ control: form.control, name: 'employee' });
  return (
    <FormDrawer open onClose={onClose} form={form} title={`Give out ${a.name}`} saveLabel="Give it" success="Recorded" fieldNames={{ employeeId: 'employee', departmentId: 'department' }} onSave={(v) => api.post(`/assets/${a.id}/give`, { employeeId: idOf(v.employee), departmentId: v.employee ? null : idOf(v.department), note: textOrNull(v.note) }).then(refresh)}>
      <PickerField control={form.control} name="employee" label="To a person" source={employeeSource} noneLabel="Nobody" placeholder="Choose a person" />
      {!person && <PickerField control={form.control} name="department" label="Or to a whole department" source={recordSource('departments')} noneLabel="None" placeholder="Choose a department" />}
      <TextAreaField control={form.control} name="note" label="Note" placeholder="With charger and bag" />
    </FormDrawer>
  );
}
const back = z.object({ condition: z.string(), note: optionalText(300) });
function ReturnForm({ asset: a, onClose }: { asset: AssetRecord; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(back), defaultValues: { condition: a.condition, note: '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={`Take back from ${holder(a)}`} saveLabel="Take back" success="Returned" onSave={(v) => api.post(`/assets/${a.id}/return`, { condition: v.condition, note: textOrNull(v.note) }).then(refresh)}>
      <SelectField control={form.control} name="condition" label="Condition now" options={labels(CONDITIONS)} />
      <TextAreaField control={form.control} name="note" label="Note" />
    </FormDrawer>
  );
}
const move = z.object({ branch: requiredPick, location: optionalPick, note: optionalText(300) });
function MoveForm({ asset: a, onClose }: { asset: AssetRecord; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(move), defaultValues: { branch: optionOf(a.branch), location: null as Option | null, note: '' } });
  const branch = useWatch({ control: form.control, name: 'branch' });
  return (
    <FormDrawer open onClose={onClose} form={form} title={`Move ${a.name}`} saveLabel="Move" success="Moved" fieldNames={{ branchId: 'branch', locationId: 'location' }} onSave={(v) => api.post(`/assets/${a.id}/move`, { branchId: idOf(v.branch), locationId: idOf(v.location), note: textOrNull(v.note) }).then(refresh)}>
      <PickerField control={form.control} name="branch" label="Branch" source={recordSource('branches')} required />
      <PickerField control={form.control} name="location" label="Place" source={recordSource('locations', branch ? { branchId: branch.id } : {})} noneLabel="Not set" />
      <TextAreaField control={form.control} name="note" label="Note" />
    </FormDrawer>
  );
}
const STEPS = {
  REPAIR_STARTED: { label: 'Send for repair', title: 'Send for repair', note: 'What’s wrong, and who is fixing it', cost: null, success: 'Sent for repair' },
  REPAIR_DONE: { label: 'Repair finished', title: 'Repair finished', note: 'What was done', cost: 'What it cost (₦)', success: 'Back from repair' },
  FOUND: { label: 'It was found', title: 'It was found', note: 'Where it was', cost: null, success: 'Marked as found' },
  DISPOSED: { label: 'Get rid of it', title: 'Get rid of this asset', note: 'Sold, scrapped or given away, and to whom', cost: 'What it brought in (₦)', success: 'Asset retired' },
};
const step = z.object({ note: requiredText(500), cost: optionalAmount });
function StepForm({ id, kind, onClose }: { id: string; kind: keyof typeof STEPS; onClose: () => void }) {
  const refresh = useRefresh();
  const s = STEPS[kind];
  const form = useForm({ resolver: zodResolver(step), defaultValues: { note: '', cost: '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={s.title} description={kind === 'DISPOSED' ? 'It can’t be given out again. Its history is kept.' : undefined} saveLabel="Save" success={s.success} onSave={(v) => api.post(`/assets/${id}/step`, { kind, note: v.note, cost: s.cost ? toNumber(v.cost) : null }).then(refresh)}>
      <TextAreaField control={form.control} name="note" label={s.note} required />
      {s.cost && <TextField control={form.control} name="cost" label={s.cost} inputMode="decimal" />}
    </FormDrawer>
  );
}

const NEXT: Record<string, (keyof typeof STEPS)[]> = { AVAILABLE: ['REPAIR_STARTED', 'DISPOSED'], ASSIGNED: ['REPAIR_STARTED'], IN_REPAIR: ['REPAIR_DONE', 'DISPOSED'], LOST: ['FOUND', 'DISPOSED'] };
export function AssetPage() {
  const { id = '' } = useParams();
  const refresh = useRefresh();
  const can = useCan();
  const query = useQuery({ queryKey: ['assets', id], queryFn: () => api.get<AssetRecord>(`/assets/${id}`) });
  const [open, setOpen] = useState<'edit' | 'give' | 'return' | 'move' | 'DAMAGED' | 'LOST' | keyof typeof STEPS | null>(null);
  const close = () => setOpen(null);
  return (
    <RecordView query={query}>
      {(a) => (
        <Page
          title={a.name} description={[a.tag, a.category.name].join(', ')} meta={<Badge tone={ASSET_STATUS[a.status].tone}>{ASSET_STATUS[a.status].label}</Badge>}
          actions={
            <>
              {(a.canManage || a.canReport) && a.status !== 'DISPOSED' && (
                <Menu>
                  <MenuTrigger asChild><Button>More <ChevronDown /></Button></MenuTrigger>
                  <MenuContent>
                    {a.canReport && <><MenuItem onSelect={() => setOpen('DAMAGED')}>Report damage</MenuItem><MenuItem onSelect={() => setOpen('LOST')}>Report as lost</MenuItem></>}
                    {a.canManage && <>{['AVAILABLE', 'ASSIGNED'].includes(a.status) && <MenuItem onSelect={() => setOpen('move')}>Move</MenuItem>}{NEXT[a.status]?.map((k) => <MenuItem key={k} danger={k === 'DISPOSED'} onSelect={() => setOpen(k)}>{STEPS[k].label}</MenuItem>)}</>}
                  </MenuContent>
                </Menu>
              )}
              {a.canManage && a.status !== 'DISPOSED' && <Button icon={<Pencil />} onClick={() => setOpen('edit')}>Edit</Button>}
              {a.canManage && a.status === 'AVAILABLE' && <Button variant="primary" onClick={() => setOpen('give')}>Give out</Button>}
              {a.canManage && a.status === 'ASSIGNED' && <Button variant="primary" onClick={() => setOpen('return')}>Take back</Button>}
            </>
          }
        >
          <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
            <div className="space-y-5">
              <Panel title="About it"><DetailList items={[['With', a.employee ? (can('employees.view') ? <Link key="e" className="text-brand hover:underline" to={`/people/${a.employee.id}`}>{a.employee.name}</Link> : a.employee.name) : a.department?.name ?? 'Nobody'], ['Where', [a.branch.name, a.location?.name].filter(Boolean).join(', ')], ['Condition', CONDITIONS[a.condition as keyof typeof CONDITIONS]], ['Serial number', a.serial], ['Bought on', day(a.boughtOn)], ['Warranty until', day(a.warrantyUntil)], ...('value' in a ? [['Cost', a.value ? money(a.value) : null] as [string, string | null], ['Supplier', a.vendor?.name] as [string, string | undefined]] : [])]} />{a.note && <p className="mt-4 whitespace-pre-line text-ink-soft">{a.note}</p>}</Panel>
              <Panel title="History" flush><ol className="divide-y divide-line">{a.events.map((e) => <li key={e.id} className="flex justify-between gap-4 px-4 py-3"><div><p>{e.text}</p>{e.note && <p className="text-ink-soft">{e.note}</p>}<p className="text-[13px] text-muted">{e.byName}, {ago(e.createdAt)}</p></div>{e.cost !== null && <span className="tabular-nums">{money(e.cost)}</span>}</li>)}</ol></Panel>
            </div>
            <Attachments subject="asset" subjectId={id} title="Photos and files" />
          </div>
          {open === 'edit' && <AssetForm record={a} onClose={close} />}
          {open === 'give' && <GiveForm asset={a} onClose={close} />}
          {open === 'return' && <ReturnForm asset={a} onClose={close} />}
          {open === 'move' && <MoveForm asset={a} onClose={close} />}
          {open && open in STEPS && <StepForm id={id} kind={open as keyof typeof STEPS} onClose={close} />}
          <ConfirmDialog open={open === 'DAMAGED' || open === 'LOST'} onOpenChange={close} title={open === 'LOST' ? 'Report it as lost?' : 'Report damage?'} body="The people who look after assets get a notification." reasonLabel="What happened" confirmLabel="Report it" danger success="Reported" onConfirm={(note) => api.post(`/assets/${id}/report`, { kind: open, note }).then(refresh)} />
        </Page>
      )}
    </RecordView>
  );
}

interface Category { id: string; name: string; code: string; status: RecordStatus }
const named = z.object({ name: requiredText(60), code });
function CategoryForm({ record: r, open, onClose, onSaved }: FormProps<Category>) {
  const form = useForm({ resolver: zodResolver(named), defaultValues: { name: r?.name ?? '', code: r?.code ?? '' } });
  return <FormDrawer open={open} onClose={onClose} form={form} title={r ? 'Edit category' : 'Add a category'} saveLabel="Save category" success="Category saved" onSave={async (v) => { await (r ? api.patch(`/asset-categories/${r.id}`, v) : api.post('/asset-categories', v)); onSaved(); }}><TextField control={form.control} name="name" label="Name" required /><TextField control={form.control} name="code" label="Short code" required /></FormDrawer>;
}
export const AssetCategoriesPage = () => <RecordList<Category> resource="asset-categories" title="Asset categories" description="Kinds of things the company owns." noun={['category', 'categories']} columns={[{ id: 'name', header: 'Name', sort: 'name', cell: (c) => <span className="font-medium">{c.name}</span> }, { id: 'code', header: 'Code', sort: 'code', cell: (c) => c.code }]} nameOf={(c) => c.name} defaultSort="name:asc" managePermission="assets.manage" Form={CategoryForm} emptyBody="Add one, such as Laptops or Furniture." noExport />;

export function EmployeeAssets({ id, name }: { id: string; name: string }) {
  const go = useNavigate();
  const list = useListState('');
  const params = { employeeId: id, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['assets', params], queryFn: () => api.get<PageOf<Asset>>('/assets', params), placeholderData: keepPreviousData });
  return <DataTable name="employee-assets" columns={ASSET_COLUMNS.filter((c) => c.id !== 'holder').map((c) => ({ ...c, sort: undefined }))} query={query} list={list} noun={['asset', 'assets']} onRowClick={(a) => void go(`/assets/${a.id}`)} empty={{ title: 'Nothing given out', body: `Company property given to ${name} appears here.` }} />;
}
