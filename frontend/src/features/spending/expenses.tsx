import { type ReactNode, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList, FigureStrip } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { DateField, PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import type { Option } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { amount, chosenDay, optionalPick, optionalText, requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { day, money, plural } from '@kore/ui/utils/format';
import { ApprovalTrail } from '@/components/shared/approval-trail';
import { Attachments } from '@/components/shared/attachments';
import { TitleCell } from '@/components/shared/cells';
import { RecordView } from '@/components/shared/record-view';
import { useOpenNew } from '@/hooks/use-open-new';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan, useMe } from '@/hooks/use-session';
import { idOf, labels, optionOf, textOrNull, today } from '@/lib/values';
import { EXPENSE_KIND, EXPENSE_STATUS, PAY_METHODS } from '@/lib/words';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import type { Expense, ExpenseRecord, Named, Totals } from './types';

const COLUMNS: Column<Expense>[] = [
  { id: 'title', header: 'Expense', cell: (e) => <TitleCell to={`/spending/${e.id}`} title={e.title} detail={e.number} /> },
  { id: 'amount', header: 'Amount', sort: 'amount', align: 'right', cell: (e) => <span className="font-medium">{money(e.amount)}</span> },
  { id: 'category', header: 'Category', cell: (e) => e.category.name },
  { id: 'department', header: 'Department', cell: (e) => e.department.name },
  { id: 'by', header: 'Asked by', cell: (e) => e.requestedBy },
  { id: 'spentOn', header: 'Date', sort: 'spentOn', cell: (e) => day(e.spentOn) },
  { id: 'kind', header: 'Kind', hiddenByDefault: true, cell: (e) => EXPENSE_KIND[e.kind] },
  { id: 'vendor', header: 'Supplier', hiddenByDefault: true, cell: (e) => e.vendor?.name },
  { id: 'project', header: 'Project', hiddenByDefault: true, cell: (e) => e.project?.name },
  { id: 'status', header: 'Status', cell: (e) => <Badge tone={EXPENSE_STATUS[e.status].tone}>{EXPENSE_STATUS[e.status].label}</Badge> },
];

const schema = z.object({ kind: z.string(), title: requiredText(), amount, spentOn: chosenDay, category: requiredPick, department: requiredPick, project: optionalPick, vendor: optionalPick, description: optionalText(1000) });
function ExpenseForm({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  const refresh = useRefresh();
  const suppliers = useCan()('vendors.view');
  const me = useMe();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { kind: 'REIMBURSEMENT', title: '', amount: '', spentOn: today(), category: null as Option | null, department: optionOf(me.department), project: null as Option | null, vendor: null as Option | null, description: '' } });
  const kind = useWatch({ control: form.control, name: 'kind' });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title="Add an expense" description="It goes for approval straight away. Add the receipt on the next page." saveLabel="Send for approval" success="Expense sent for approval" fieldNames={{ categoryId: 'category', departmentId: 'department', projectId: 'project', vendorId: 'vendor' }}
      onSave={async (v) => {
        const { id } = await api.post<{ id: string }>('/expenses', { kind: v.kind, title: v.title, amount: Number(v.amount), spentOn: v.spentOn, categoryId: idOf(v.category), departmentId: idOf(v.department), projectId: idOf(v.project), vendorId: idOf(v.vendor), description: textOrNull(v.description) });
        refresh();
        onAdded(id);
      }}
    >
      <SelectField control={form.control} name="kind" label="What is it?" options={[{ value: 'REIMBURSEMENT', label: 'I paid, and need it back' }, { value: 'PAYMENT', label: 'The company needs to pay someone' }]} />
      <TextField control={form.control} name="title" label="What for" placeholder="Diesel for the Lagos office" required />
      <TextField control={form.control} name="amount" label="Amount (₦)" inputMode="decimal" required className="half" />
      <DateField control={form.control} name="spentOn" label={kind === 'PAYMENT' ? 'Date' : 'Date you paid'} required className="half" />
      <PickerField control={form.control} name="category" label="Category" source={recordSource('expense-categories')} required className="half" />
      <PickerField control={form.control} name="department" label="Department" source={recordSource('departments')} required className="half" />
      <PickerField control={form.control} name="project" label="Project" source={recordSource('projects')} noneLabel="None" className="half" />
      {suppliers && <PickerField control={form.control} name="vendor" label="Supplier" source={recordSource('vendors')} noneLabel="None" className="half" />}
      <TextAreaField control={form.control} name="description" label="Details" />
    </FormDrawer>
  );
}

export function ExpensesPage() {
  const go = useNavigate();
  const openNew = useOpenNew();
  const can = useCan();
  const list = useListState('number:desc');
  const mine = list.values.show === 'mine';
  const filters = { mine: mine || undefined, status: list.values.status, categoryId: list.values.category, search: list.search };
  const params = { ...filters, sort: list.sort, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['expenses', params], queryFn: () => api.get<PageOf<Expense>>('/expenses', params), placeholderData: keepPreviousData });
  const totals = useQuery({ queryKey: ['expenses', 'totals', filters], queryFn: () => api.get<Totals>('/expenses/totals', { ...filters, status: undefined }), placeholderData: keepPreviousData }).data;
  const categories = useQuery({ queryKey: ['expense-categories', 'all'], queryFn: () => api.get<PageOf<Named>>('/expense-categories', { pageSize: 100 }) }).data?.data ?? [];
  const add = can('expenses.create') && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Add expense</Button>;
  const figure = (label: string, t?: { amount: number; count: number }) => ({ label, value: t && money(t.amount), note: t && plural(t.count, 'expense', 'expenses') });
  return (
    <Page title="Expenses" description="Money spent, or asked for, and where each request has got to." actions={add}>
      <div className="space-y-5">
        <FigureStrip items={[figure('Waiting for approval', totals?.waiting), figure('Approved, to be paid', totals?.approved), figure('Paid', totals?.paid), figure('Turned down', totals?.rejected)]} />
        <DataTable
          name="expenses" columns={COLUMNS} query={query} list={list} noun={['expense', 'expenses']} searchPlaceholder="Search title, number or person" filterKeys={['status', 'category', 'show']} onRowClick={(e) => void go(`/spending/${e.id}`)}
          filters={
            <>
              <Button aria-pressed={mine} variant={mine ? 'primary' : 'secondary'} onClick={() => list.set({ show: mine ? null : 'mine' })}>Only mine</Button>
              <FilterSelect label="Status" value={list.values.status} onChange={(status) => list.set({ status })} options={labels(EXPENSE_STATUS)} />
              <FilterSelect label="Category" value={list.values.category} onChange={(category) => list.set({ category })} options={categories.map((c) => ({ value: c.id, label: c.name }))} />
            </>
          }
          exportTo={can('expenses.export') ? { path: '/expenses/export', params: filters } : undefined}
          empty={{ title: 'No expenses yet', body: 'Ask to be paid back, or for the company to pay someone.', action: add }}
        />
      </div>
      <ExpenseForm key={`new-${list.values.new}`} open={list.values.new === '1'} onClose={() => list.set({ new: null })} onAdded={(id) => openNew(`/spending/${id}`)} />
    </Page>
  );
}

const pay = z.object({ paidOn: chosenDay, method: z.string(), reference: optionalText(80), box: optionalPick }).refine((v) => v.method !== 'Petty cash' || v.box, { path: ['box'], message: 'Choose which box.' });
function PayForm({ expense: e, onClose }: { expense: ExpenseRecord; onClose: () => void }) {
  const refresh = useRefresh();
  const can = useCan();
  const form = useForm({ resolver: zodResolver(pay), defaultValues: { paidOn: today(), method: 'Bank transfer', reference: '', box: null as Option | null } });
  const method = useWatch({ control: form.control, name: 'method' });
  const methods = PAY_METHODS.filter((m) => m !== 'Petty cash' || can('finance.manage'));
  return (
    <FormDrawer open onClose={onClose} form={form} title={`Record payment of ${money(e.amount)}`} description="This doesn’t move any money. Pay it with your bank first, then record it here." saveLabel="Record payment" success="Payment recorded" fieldNames={{ boxId: 'box' }} onSave={(v) => api.post(`/expenses/${e.id}/pay`, { paidOn: v.paidOn, method: v.method, reference: textOrNull(v.reference), boxId: v.method === 'Petty cash' ? idOf(v.box) : null }).then(refresh)}>
      <DateField control={form.control} name="paidOn" label="Date paid" max={today()} required className="half" />
      <SelectField control={form.control} name="method" label="How" options={methods.map((m) => ({ value: m, label: m }))} className="half" />
      {method === 'Petty cash' && <PickerField control={form.control} name="box" label="Petty cash box" source={recordSource('petty-cash-boxes')} required />}
      <TextField control={form.control} name="reference" label="Reference" hint="From your bank, so it can be found later." />
    </FormDrawer>
  );
}

export function ExpensePage() {
  const { id = '' } = useParams();
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['expenses', id], queryFn: () => api.get<ExpenseRecord>(`/expenses/${id}`) });
  const [open, setOpen] = useState<'pay' | 'cancel' | null>(null);
  return (
    <RecordView query={query}>
      {(e) => (
        <Page title={e.title} description={`${e.number}, ${EXPENSE_KIND[e.kind].toLowerCase()}`} meta={<Badge tone={EXPENSE_STATUS[e.status].tone}>{EXPENSE_STATUS[e.status].label}</Badge>} actions={<>{e.canCancel && <Button onClick={() => setOpen('cancel')}>Cancel expense</Button>}{e.canPay && <Button variant="primary" onClick={() => setOpen('pay')}>Record payment</Button>}</>}>
          <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
            <div className="space-y-5">
              <Panel title={<span className="text-2xl font-semibold tabular-nums">{money(e.amount)}</span>}>
                <DetailList items={[['Date', day(e.spentOn)], ['Asked by', e.requestedBy], ['Category', e.category.name], ['Department', e.department.name], ['Project', e.project?.name], ['Supplier', e.vendor?.name], ...(e.purchaseOrder ? [['Purchase order', <Link key="o" className="text-brand hover:underline" to={`/purchasing/orders/${e.purchaseOrder.id}`}>{e.purchaseOrder.number}</Link>] as [string, ReactNode]] : [])]} />
                {e.description && <p className="mt-4 max-w-prose whitespace-pre-line text-ink-soft">{e.description}</p>}
              </Panel>
              {e.status === 'PAID' && <Panel title="Payment"><DetailList items={[['Date paid', day(e.paidOn)], ['How', e.payMethod], ['Reference', e.payReference], ['Recorded by', e.paidBy]]} /></Panel>}
              <Attachments subject="expense" subjectId={id} title="Receipts and files" hint="No receipt yet." />
            </div>
            <div className="space-y-5">
              <ApprovalTrail approvals={e.approvals} />
              {e.budget && (
                <Panel title={`${e.budget.year} budget`} description={`${e.department.name}, ${e.category.name.toLowerCase()} where it has its own`}>
                  <Meter used={e.budget.used} total={e.budget.amount} />
                  <p className="mt-2">{money(e.budget.used)} of {money(e.budget.amount)} used. <span className={e.budget.left < 0 ? 'font-medium text-danger' : 'text-muted'}>{e.budget.left < 0 ? `${money(-e.budget.left)} over.` : `${money(e.budget.left)} left.`}</span></p>
                </Panel>
              )}
            </div>
          </div>
          {open === 'pay' && <PayForm expense={e} onClose={() => setOpen(null)} />}
          <ConfirmDialog open={open === 'cancel'} onOpenChange={() => setOpen(null)} title="Cancel this expense?" body="It won’t be paid. You can add a new one later." reasonLabel="Reason" confirmLabel="Cancel expense" danger success="Expense cancelled" onConfirm={(reason) => api.post(`/expenses/${id}/cancel`, { reason }).then(refresh)} />
        </Page>
      )}
    </RecordView>
  );
}

/** How much of a budget is used. Turns red only when it's over. */
export function Meter({ used, total }: { used: number; total: number }) {
  const share = total > 0 ? Math.min(100, (used / total) * 100) : used > 0 ? 100 : 0;
  return <div className="h-2 overflow-hidden rounded-full bg-ink/8" role="progressbar" aria-label="Budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)}><div className={`h-full rounded-full ${used > total ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${share}%` }} /></div>;
}
