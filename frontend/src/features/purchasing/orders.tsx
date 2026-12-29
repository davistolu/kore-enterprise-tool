import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { DateField, PickerField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import type { Option } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { amount, chosenDay, code, optionalEmail, optionalText, quantity, requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { day, money } from '@kore/ui/utils/format';
import { Attachments } from '@/components/shared/attachments';
import { None, TitleCell } from '@/components/shared/cells';
import { LineTable } from '@/components/shared/line-items';
import { RecordView } from '@/components/shared/record-view';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { useRefresh } from '@/hooks/use-refresh';
import { idOf, labels, textOrNull, today } from '@/lib/values';
import { EXPENSE_STATUS, ORDER_STATUS } from '@/lib/words';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import type { Order, OrderRecord, Vendor } from './types';

const COLUMNS: Column<Order>[] = [
  { id: 'number', header: 'Order', cell: (o) => <TitleCell to={`/purchasing/orders/${o.id}`} title={o.number} detail={o.request?.title} /> },
  { id: 'vendor', header: 'Supplier', cell: (o) => o.vendor.name },
  { id: 'total', header: 'Total', align: 'right', cell: (o) => <span className="font-medium">{money(o.total)}</span> },
  { id: 'paid', header: 'Paid', align: 'right', cell: (o) => money(o.paid) },
  { id: 'department', header: 'Department', cell: (o) => o.department.name },
  { id: 'expected', header: 'Expected', cell: (o) => (o.expectedOn ? <span className={o.expectedOn < today() && ['SENT', 'PART_RECEIVED'].includes(o.status) ? 'font-medium text-danger' : ''}>{day(o.expectedOn)}{o.expectedOn < today() && ['SENT', 'PART_RECEIVED'].includes(o.status) && ', late'}</span> : <None>No date</None>) },
  { id: 'status', header: 'Status', cell: (o) => <Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge> },
];
export function PurchaseOrdersPage() {
  const go = useNavigate();
  const list = useListState('');
  const params = { status: list.values.status, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['purchase-orders', params], queryFn: () => api.get<PageOf<Order>>('/purchase-orders', params), placeholderData: keepPreviousData });
  return (
    <Page title="Purchase orders" description="What was ordered, what has arrived and what is paid. Orders start from an approved request.">
      <DataTable name="purchase-orders" columns={COLUMNS} query={query} list={list} noun={['order', 'orders']} searchPlaceholder="Search number or supplier" filterKeys={['status']} onRowClick={(o) => void go(`/purchasing/orders/${o.id}`)} filters={<FilterSelect label="Status" value={list.values.status} onChange={(status) => list.set({ status })} options={labels(ORDER_STATUS)} />} empty={{ title: 'No orders yet', body: 'Open an approved request and place an order from it.' }} />
    </Page>
  );
}

const delivery = z.object({ receivedOn: chosenDay, note: optionalText(300), lines: z.array(z.object({ lineId: z.string(), name: z.string(), left: z.number(), quantity })) }).superRefine((v, c) => v.lines.forEach((l, i) => Number(l.quantity) > l.left && c.addIssue({ code: 'custom', path: ['lines', i, 'quantity'], message: `Only ${l.left} left.` })));
function DeliveryForm({ order: o, onClose }: { order: OrderRecord; onClose: () => void }) {
  const refresh = useRefresh();
  const open = o.lines.filter((l) => l.received < l.quantity);
  const form = useForm({ resolver: zodResolver(delivery), defaultValues: { receivedOn: today(), note: '', lines: open.map((l) => ({ lineId: l.id, name: l.name, left: Math.round((l.quantity - l.received) * 100) / 100, quantity: String(Math.round((l.quantity - l.received) * 100) / 100) })) } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Record a delivery" description="Count what arrived. Use 0 for anything that didn’t." saveLabel="Record delivery" success="Delivery recorded" onSave={(v) => api.post(`/purchase-orders/${o.id}/receive`, { receivedOn: v.receivedOn, note: textOrNull(v.note), lines: v.lines.map((l) => ({ lineId: l.lineId, quantity: Number(l.quantity) })) }).then(refresh)}>
      <DateField control={form.control} name="receivedOn" label="Date it arrived" max={today()} required />
      {open.map((l, i) => <TextField key={l.id} control={form.control} name={`lines.${i}.quantity`} label={l.name} hint={`${Math.round((l.quantity - l.received) * 100) / 100} ${l.unit ?? ''} still to come`} inputMode="decimal" />)}
      <TextAreaField control={form.control} name="note" label="Note" placeholder="Two boxes were damaged" />
    </FormDrawer>
  );
}

const bill = z.object({ title: requiredText(), amount, spentOn: chosenDay, category: requiredPick });
function BillForm({ order: o, onClose }: { order: OrderRecord; onClose: () => void }) {
  const refresh = useRefresh();
  const left = Math.max(0, Math.round((o.total - o.billed) * 100) / 100);
  const form = useForm({ resolver: zodResolver(bill), defaultValues: { title: `Bill for ${o.number}`, amount: String(left), spentOn: today(), category: null as Option | null } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Add the supplier’s bill" description="It becomes an expense and goes for approval before it’s paid." saveLabel="Add bill" success="Bill sent for approval" fieldNames={{ categoryId: 'category' }} onSave={(v) => api.post(`/purchase-orders/${o.id}/bill`, { title: v.title, amount: Number(v.amount), spentOn: v.spentOn, categoryId: idOf(v.category) }).then(refresh)}>
      <TextField control={form.control} name="title" label="Bill" hint="Put the supplier’s invoice number here." required />
      <TextField control={form.control} name="amount" label="Amount (₦)" hint={`${money(left)} not billed yet`} inputMode="decimal" required className="half" />
      <DateField control={form.control} name="spentOn" label="Date on the bill" required className="half" />
      <PickerField control={form.control} name="category" label="Spending category" source={recordSource('expense-categories')} required />
    </FormDrawer>
  );
}

export function PurchaseOrderPage() {
  const { id = '' } = useParams();
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['purchase-orders', id], queryFn: () => api.get<OrderRecord>(`/purchase-orders/${id}`) });
  const [open, setOpen] = useState<'receive' | 'bill' | 'cancel' | null>(null);
  return (
    <RecordView query={query}>
      {(o) => (
        <Page title={`${o.number}, ${o.vendor.name}`} description={o.request ? <>For <Link className="text-brand hover:underline" to={`/purchasing/requests/${o.request.id}`}>{o.request.title}</Link></> : undefined} meta={<Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge>} actions={<>{o.canCancel && <Button onClick={() => setOpen('cancel')}>Cancel order</Button>}{o.canBill && <Button onClick={() => setOpen('bill')}>Add bill</Button>}{o.canReceive && <Button variant="primary" onClick={() => setOpen('receive')}>Record delivery</Button>}</>}>
          <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
            <div className="space-y-5">
              <Panel title="Items" flush><LineTable lines={o.lines} total={o.total} received /></Panel>
              <Panel title="Deliveries" flush>
                {o.deliveries.length === 0 ? <p className="px-4 py-3 text-muted">Nothing has arrived yet.</p> : <ul className="divide-y divide-line">{o.deliveries.map((d) => <li key={d.id} className="px-4 py-3"><p className="font-medium">{day(d.receivedOn)}</p><p className="text-ink-soft">{d.lines.filter((l) => l.quantity > 0).map((l) => `${l.quantity} × ${l.name ?? o.lines.find((x) => x.id === l.lineId)?.name ?? 'item'}`).join(', ')}</p>{d.note && <p className="text-ink-soft">{d.note}</p>}<p className="text-[13px] text-muted">Recorded by {d.byName}</p></li>)}</ul>}
              </Panel>
              <Attachments subject="purchase_order" subjectId={id} />
            </div>
            <div className="space-y-5">
              <Panel title="Order"><DetailList className="xl:grid-cols-1" items={[['Total', money(o.total)], ['Billed', money(o.billed)], ['Paid', money(o.paid)], ['Expected on', day(o.expectedOn)], ['Department', o.department.name], ['Placed by', `${o.createdBy}, ${day(o.createdAt)}`], ['Terms', o.terms]]} /></Panel>
              <Panel title="Bills" flush>{o.bills.length === 0 ? <p className="px-4 py-3 text-muted">None yet.</p> : <ul className="divide-y divide-line">{o.bills.map((b) => <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3"><TitleCell to={`/spending/${b.id}`} title={b.title} detail={`${b.number}, ${money(b.amount)}`} /><Badge tone={EXPENSE_STATUS[b.status].tone}>{EXPENSE_STATUS[b.status].label}</Badge></li>)}</ul>}</Panel>
            </div>
          </div>
          {open === 'receive' && <DeliveryForm order={o} onClose={() => setOpen(null)} />}
          {open === 'bill' && <BillForm order={o} onClose={() => setOpen(null)} />}
          <ConfirmDialog open={open === 'cancel'} onOpenChange={() => setOpen(null)} title="Cancel this order?" body="Tell the supplier yourself. Nothing is sent to them from here." reasonLabel="Reason" confirmLabel="Cancel order" danger success="Order cancelled" onConfirm={(reason) => api.post(`/purchase-orders/${id}/cancel`, { reason }).then(refresh)} />
        </Page>
      )}
    </RecordView>
  );
}

const vendor = z.object({ name: requiredText(), code, supplies: optionalText(200), contactName: optionalText(80), email: optionalEmail, phone: optionalText(30), address: optionalText(250), taxNumber: optionalText(40), bankName: optionalText(80), bankAccount: optionalText(40) });
function VendorForm({ record: r, open, onClose, onSaved }: FormProps<Vendor>) {
  const form = useForm({ resolver: zodResolver(vendor), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', supplies: r?.supplies ?? '', contactName: r?.contactName ?? '', email: r?.email ?? '', phone: r?.phone ?? '', address: r?.address ?? '', taxNumber: r?.taxNumber ?? '', bankName: r?.bankName ?? '', bankAccount: r?.bankAccount ?? '' } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={r ? 'Edit supplier' : 'Add a supplier'} saveLabel="Save supplier" success="Supplier saved" onSave={async (v) => { const body = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, textOrNull(x)])); await (r ? api.patch(`/vendors/${r.id}`, body) : api.post('/vendors', body)); onSaved(); }}>
      <TextField control={form.control} name="name" label="Name" required className="half" />
      <TextField control={form.control} name="code" label="Short code" required className="half" />
      <TextField control={form.control} name="supplies" label="What they supply" />
      <TextField control={form.control} name="contactName" label="Contact person" className="half" />
      <TextField control={form.control} name="phone" label="Phone" type="tel" className="half" />
      <TextField control={form.control} name="email" label="Email" type="email" className="half" />
      <TextField control={form.control} name="taxNumber" label="Tax number" className="half" />
      <TextAreaField control={form.control} name="address" label="Address" rows={2} />
      <TextField control={form.control} name="bankName" label="Bank" className="half" />
      <TextField control={form.control} name="bankAccount" label="Account number" hint="Call the supplier before changing this. Changes are recorded." inputMode="numeric" className="half" />
    </FormDrawer>
  );
}
const VENDORS: Column<Vendor>[] = [{ id: 'name', header: 'Name', sort: 'name', cell: (v) => <span className="font-medium">{v.name}<span className="block text-[13px] font-normal text-muted">{v.supplies}</span></span> }, { id: 'code', header: 'Code', sort: 'code', cell: (v) => v.code }, { id: 'contact', header: 'Contact', cell: (v) => v.contactName ?? <None /> }, { id: 'phone', header: 'Phone', cell: (v) => v.phone ?? <None /> }, { id: 'email', header: 'Email', cell: (v) => v.email ?? <None /> }];
export const SuppliersPage = () => <RecordList<Vendor> resource="vendors" title="Suppliers" description="Companies we buy from." noun={['supplier', 'suppliers']} columns={VENDORS} nameOf={(v) => v.name} defaultSort="name:asc" managePermission="vendors.manage" Form={VendorForm} emptyBody="Add one before placing an order." noExport />;
