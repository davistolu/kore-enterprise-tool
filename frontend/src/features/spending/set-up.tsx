import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { type Column, DataTable } from '@kore/ui/components/data-display/data-table';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState } from '@kore/ui/components/feedback/states';
import { DateField, PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Panel } from '@kore/ui/components/ui/display';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { amount, chosenDay, code, optionalPick, optionalText, requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { dayTime, day, money } from '@kore/ui/utils/format';
import { None } from '@/components/shared/cells';
import { PanelView } from '@/components/shared/record-view';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, labels, optionOf, textOrNull, today } from '@/lib/values';
import { EVERY } from '@/lib/words';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { Meter } from './expenses';
import type { Budget, Named, PettyBox, Regular } from './types';

const budget = z.object({ department: requiredPick, category: optionalPick, amount, note: optionalText(300) });
function BudgetForm({ record: b, year, onClose }: { record: Budget | null; year: number; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(budget), defaultValues: { department: optionOf(b?.department), category: optionOf(b?.category), amount: b ? String(b.amount) : '', note: b?.note ?? '' } });
  return (
    <FormDrawer
      open onClose={onClose} form={form} title={b ? 'Edit budget' : `Add a ${year} budget`} saveLabel="Save budget" success="Budget saved" fieldNames={{ departmentId: 'department', categoryId: 'category' }}
      onSave={(v) => {
        const body = { year, departmentId: idOf(v.department), categoryId: idOf(v.category), amount: Number(v.amount), note: textOrNull(v.note) };
        return (b ? api.patch(`/budgets/${b.id}`, body) : api.post('/budgets', body)).then(refresh);
      }}
    >
      <PickerField control={form.control} name="department" label="Department" source={recordSource('departments')} required className="half" />
      <PickerField control={form.control} name="category" label="Category" source={recordSource('expense-categories')} noneLabel="Everything" placeholder="Everything" className="half" />
      <TextField control={form.control} name="amount" label="Amount for the year (₦)" inputMode="decimal" required />
      <TextAreaField control={form.control} name="note" label="Note" />
    </FormDrawer>
  );
}

export function BudgetsPage() {
  const refresh = useRefresh();
  const manage = useCan()('finance.manage');
  const list = useListState('');
  const now = Number(today().slice(0, 4));
  const year = Number(list.values.year) || now;
  const query = useQuery({ queryKey: ['budgets', year], queryFn: () => api.get<Budget[]>('/budgets', { year }), placeholderData: keepPreviousData });
  const [editing, setEditing] = useState<Budget | 'new' | null>(null);
  const [removing, setRemoving] = useState<Budget | null>(null);
  const move = (to: number) => list.set({ year: to === now ? null : to });
  const add = manage && <Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>Add budget</Button>;
  return (
    <Page title="Budgets" description="What each department may spend in a year. Paid and approved spending both count." actions={<><div className="flex items-center gap-1"><Button size="icon" aria-label="Year before" icon={<ChevronLeft />} onClick={() => move(year - 1)} /><span className="w-14 text-center font-medium tabular-nums">{year}</span><Button size="icon" aria-label="Year after" icon={<ChevronRight />} onClick={() => move(year + 1)} /></div>{add}</>}>
      <PanelView query={query}>
        {(rows) => rows.length === 0 ? <div className="rounded-lg border border-line bg-surface"><EmptyState title={`No budgets for ${year}`} body="Spending still works without one." action={add} /></div> : (
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full">
              <thead><tr className="border-b border-line bg-sunken text-left text-[13px] text-muted">{['Department', 'Category', 'Budget', 'Paid', 'To be paid', 'Waiting', 'Used', 'Left'].map((h, i) => <th key={h} className={`px-4 py-2.5 font-medium whitespace-nowrap ${i > 1 && i !== 6 ? 'text-right' : ''}`}>{h}</th>)}{manage && <th className="w-20"><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-3 font-medium">{b.department.name}{b.note && <span className="block text-[13px] font-normal text-muted">{b.note}</span>}</td>
                    <td className="px-4 py-3">{b.category?.name ?? <None>Everything</None>}</td>
                    <td className="px-4 py-3 text-right">{money(b.amount)}</td><td className="px-4 py-3 text-right">{money(b.paid)}</td><td className="px-4 py-3 text-right">{money(b.approved)}</td><td className="px-4 py-3 text-right text-muted">{money(b.waiting)}</td>
                    <td className="min-w-32 px-4 py-3"><Meter used={b.paid + b.approved} total={b.amount} /></td>
                    <td className={`px-4 py-3 text-right font-medium ${b.left < 0 ? 'text-danger' : ''}`}>{b.left < 0 ? `${money(-b.left)} over` : money(b.left)}</td>
                    {manage && <td className="pr-2 text-right whitespace-nowrap"><Button variant="ghost" size="icon-sm" aria-label={`Edit ${b.department.name} budget`} icon={<Pencil />} onClick={() => setEditing(b)} /><Button variant="ghost" size="icon-sm" aria-label={`Remove ${b.department.name} budget`} icon={<Trash2 />} onClick={() => setRemoving(b)} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelView>
      {editing && <BudgetForm record={editing === 'new' ? null : editing} year={year} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!removing} onOpenChange={() => setRemoving(null)} title={`Remove the ${removing?.department.name} budget?`} body="Its spending stays." confirmLabel="Remove" danger success="Budget removed" onConfirm={() => api.delete(`/budgets/${removing!.id}`).then(refresh)} />
    </Page>
  );
}

const named = z.object({ name: requiredText(80), code, description: optionalText(300) });
function namedForm(resource: string, noun: string) {
  return function NamedForm({ record: r, open, onClose, onSaved }: FormProps<Named>) {
    const form = useForm({ resolver: zodResolver(named), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', description: r?.description ?? '' } });
    return (
      <FormDrawer open={open} onClose={onClose} form={form} title={r ? `Edit ${noun}` : `Add ${noun}`} saveLabel="Save" success="Saved" onSave={async (v) => { const body = { ...v, description: textOrNull(v.description) }; await (r ? api.patch(`/${resource}/${r.id}`, body) : api.post(`/${resource}`, body)); onSaved(); }}>
        <TextField control={form.control} name="name" label="Name" required />
        <TextField control={form.control} name="code" label="Short code" required />
        <TextAreaField control={form.control} name="description" label="Notes" />
      </FormDrawer>
    );
  };
}
const NAMED: Column<Named>[] = [{ id: 'name', header: 'Name', sort: 'name', cell: (r) => <span className="font-medium">{r.name}</span> }, { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code }, { id: 'description', header: 'Notes', cell: (r) => r.description ?? <None /> }];
const CategoryForm = namedForm('expense-categories', 'category');
const ProjectForm = namedForm('projects', 'project');
export const CategoriesPage = () => <RecordList<Named> resource="expense-categories" title="Spending categories" description="What money is spent on. Used for budgets and reports." noun={['category', 'categories']} columns={NAMED} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="finance.manage" Form={CategoryForm} emptyBody="Add one, such as Fuel or Office supplies." noExport />;
export const ProjectsPage = () => <RecordList<Named> resource="projects" title="Projects" description="Group spending by the work it was for." noun={['project', 'projects']} columns={NAMED} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="finance.manage" Form={ProjectForm} emptyBody="Add one to see what a piece of work costs." noExport />;

const regular = z.object({ name: requiredText(), amount, every: z.string(), nextOn: chosenDay, category: requiredPick, department: requiredPick, vendor: optionalPick });
function RegularForm({ record: r, open, onClose, onSaved }: FormProps<Regular>) {
  const form = useForm({ resolver: zodResolver(regular), defaultValues: { name: r?.name ?? '', amount: r ? String(r.amount) : '', every: r?.every ?? 'MONTH', nextOn: r?.nextOn ?? '', category: optionOf(r?.category), department: optionOf(r?.department), vendor: optionOf(r?.vendor) } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={r ? 'Edit regular payment' : 'Add a regular payment'} description="On each date an expense is added and sent for approval. Nothing is paid by itself." saveLabel="Save" success="Regular payment saved" fieldNames={{ categoryId: 'category', departmentId: 'department', vendorId: 'vendor' }} onSave={async (v) => { const body = { name: v.name, amount: Number(v.amount), every: v.every, nextOn: v.nextOn, categoryId: idOf(v.category), departmentId: idOf(v.department), vendorId: idOf(v.vendor) }; await (r ? api.patch(`/recurring-expenses/${r.id}`, body) : api.post('/recurring-expenses', body)); onSaved(); }}>
      <TextField control={form.control} name="name" label="Name" placeholder="Office rent" required />
      <TextField control={form.control} name="amount" label="Amount (₦)" inputMode="decimal" required />
      <SelectField control={form.control} name="every" label="How often" options={labels(EVERY)} className="half" />
      <DateField control={form.control} name="nextOn" label="Next date" required className="half" />
      <PickerField control={form.control} name="category" label="Category" source={recordSource('expense-categories')} required className="half" />
      <PickerField control={form.control} name="department" label="Department" source={recordSource('departments')} required className="half" />
      <PickerField control={form.control} name="vendor" label="Supplier" source={recordSource('vendors')} noneLabel="None" />
    </FormDrawer>
  );
}
const REGULAR: Column<Regular>[] = [{ id: 'name', header: 'Name', sort: 'name', cell: (r) => <span className="font-medium">{r.name}</span> }, { id: 'amount', header: 'Amount', align: 'right', cell: (r) => money(r.amount) }, { id: 'every', header: 'How often', cell: (r) => EVERY[r.every as keyof typeof EVERY] }, { id: 'next', header: 'Next date', sort: 'nextOn', cell: (r) => day(r.nextOn) }, { id: 'category', header: 'Category', cell: (r) => r.category.name }, { id: 'department', header: 'Department', cell: (r) => r.department.name }, { id: 'vendor', header: 'Supplier', cell: (r) => r.vendor?.name ?? <None /> }];
export const RegularPaymentsPage = () => <RecordList<Regular> resource="recurring-expenses" title="Regular payments" description="Rent, subscriptions and other costs that come round again." noun={['regular payment', 'regular payments']} columns={REGULAR} nameOf={(r) => r.name} defaultSort="nextOn:asc" managePermission="finance.manage" Form={RegularForm} emptyBody="Add rent or a subscription so it’s never forgotten." noExport />;

const box = z.object({ name: requiredText(80), branch: requiredPick, keeper: requiredText(80) });
function BoxForm({ record: r, open, onClose, onSaved }: FormProps<PettyBox>) {
  const form = useForm({ resolver: zodResolver(box), defaultValues: { name: r?.name ?? '', branch: optionOf(r?.branch), keeper: r?.keeper ?? '' } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={r ? 'Edit petty cash box' : 'Add a petty cash box'} saveLabel="Save box" success="Box saved" fieldNames={{ branchId: 'branch' }} onSave={async (v) => { const body = { name: v.name, branchId: idOf(v.branch), keeper: v.keeper }; await (r ? api.patch(`/petty-cash-boxes/${r.id}`, body) : api.post('/petty-cash-boxes', body)); onSaved(); }}>
      <TextField control={form.control} name="name" label="Name" required />
      <PickerField control={form.control} name="branch" label="Branch" source={recordSource('branches')} required className="half" />
      <TextField control={form.control} name="keeper" label="Who looks after it" required className="half" />
    </FormDrawer>
  );
}
export function PettyCashPage() {
  const go = useNavigate();
  const balances = useQuery({ queryKey: ['petty-cash', 'balances'], queryFn: () => api.get<Record<string, number>>('/petty-cash/balances') }).data;
  const columns: Column<PettyBox>[] = [{ id: 'name', header: 'Name', sort: 'name', cell: (r) => <span className="font-medium">{r.name}</span> }, { id: 'balance', header: 'Cash in it', align: 'right', cell: (r) => (balances ? money(balances[r.id] ?? 0) : '…') }, { id: 'branch', header: 'Branch', cell: (r) => r.branch.name }, { id: 'keeper', header: 'Looked after by', cell: (r) => r.keeper }];
  return <RecordList<PettyBox> resource="petty-cash-boxes" title="Petty cash" description="Small cash kept in each office. Open a box to see what went in and out." noun={['box', 'boxes']} columns={columns} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="finance.manage" Form={BoxForm} emptyBody="Add a box for each office that keeps cash." noExport onOpen={(r) => void go(`/spending/petty-cash/${r.id}`)} />;
}

interface Entry { id: string; amount: number; text: string; expenseId: string | null; byName: string; createdAt: string }
const cash = z.object({ way: z.enum(['IN', 'OUT']), amount, text: requiredText(200) });
function CashForm({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(cash), defaultValues: { way: 'IN' as 'IN' | 'OUT', amount: '', text: '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Record cash" description="Entries can’t be edited. If one is wrong, add another that puts it right." saveLabel="Record" success="Cash recorded" onSave={(v) => api.post(`/petty-cash/${id}/entries`, { ...v, amount: Number(v.amount) }).then(refresh)}>
      <SelectField control={form.control} name="way" label="Which way" options={[{ value: 'IN', label: 'Put in' }, { value: 'OUT', label: 'Taken out' }]} className="half" />
      <TextField control={form.control} name="amount" label="Amount (₦)" inputMode="decimal" required className="half" />
      <TextField control={form.control} name="text" label="What for" required />
    </FormDrawer>
  );
}
const ENTRIES: Column<Entry>[] = [{ id: 'text', header: 'What for', cell: (e) => e.text }, { id: 'in', header: 'Put in', align: 'right', cell: (e) => (e.amount > 0 ? money(e.amount) : <span />) }, { id: 'out', header: 'Taken out', align: 'right', cell: (e) => (e.amount < 0 ? money(-e.amount) : <span />) }, { id: 'by', header: 'By', cell: (e) => e.byName }, { id: 'at', header: 'When', cell: (e) => dayTime(e.createdAt) }];
export function PettyBoxPage() {
  const { id = '' } = useParams();
  const list = useListState('');
  const [adding, setAdding] = useState(false);
  const params = { page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['petty-cash', id, params], queryFn: () => api.get<PageOf<Entry>>(`/petty-cash/${id}/entries`, params), placeholderData: keepPreviousData });
  const balances = useQuery({ queryKey: ['petty-cash', 'balances'], queryFn: () => api.get<Record<string, number>>('/petty-cash/balances') }).data;
  const { data: b } = useQuery({ queryKey: ['petty-cash-boxes', id], queryFn: () => api.get<PettyBox>(`/petty-cash-boxes/${id}`) });
  return (
    <Page title={b?.name ?? 'Petty cash'} description={b && `${b.branch.name}, looked after by ${b.keeper}`} actions={<Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Record cash</Button>}>
      <div className="space-y-5">
        <Panel className="max-w-xs"><p className="text-[13px] text-muted">Cash in it now</p><p className="text-2xl font-semibold tabular-nums">{balances ? money(balances[id] ?? 0) : '…'}</p></Panel>
        <DataTable name="petty-entries" columns={ENTRIES} query={query} list={list} noun={['entry', 'entries']} empty={{ title: 'Nothing recorded yet', body: 'Start with the cash that is in the box today.' }} />
      </div>
      {adding && <CashForm id={id} onClose={() => setAdding(false)} />}
    </Page>
  );
}
