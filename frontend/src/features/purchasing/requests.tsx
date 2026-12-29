import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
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
import { amount, optionalDay, optionalText, requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { day, money, plural } from '@kore/ui/utils/format';
import { ApprovalTrail } from '@/components/shared/approval-trail';
import { Attachments } from '@/components/shared/attachments';
import { None, TitleCell } from '@/components/shared/cells';
import { emptyLine, LineItems, lineSchema, LineTable, toLines } from '@/components/shared/line-items';
import { RecordView } from '@/components/shared/record-view';
import { useOpenNew } from '@/hooks/use-open-new';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan, useMe } from '@/hooks/use-session';
import { idOf, labels, optionOf, textOrNull, today } from '@/lib/values';
import { ORDER_STATUS, REQUEST_STATUS } from '@/lib/words';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import type { Quotation, Request, RequestRecord } from './types';

const COLUMNS: Column<Request>[] = [
  { id: 'title', header: 'Request', cell: (r) => <TitleCell to={`/purchasing/requests/${r.id}`} title={r.title} detail={`${r.number}, ${plural(r.items, 'item', 'items')}`} /> },
  { id: 'estimate', header: 'Estimate', align: 'right', cell: (r) => <span className="font-medium">{money(r.estimate)}</span> },
  { id: 'department', header: 'Department', cell: (r) => r.department.name },
  { id: 'by', header: 'Asked by', cell: (r) => r.requestedBy },
  { id: 'needed', header: 'Needed by', cell: (r) => (r.neededBy ? day(r.neededBy) : <None>No date</None>) },
  { id: 'status', header: 'Status', cell: (r) => <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge> },
];

const lines = z.array(lineSchema).min(1, 'Add at least one item.');
const schema = z.object({ title: requiredText(), department: requiredPick, neededBy: optionalDay, reason: optionalText(1000), lines });
function RequestForm({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  const refresh = useRefresh();
  const me = useMe();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { title: '', department: optionOf(me.department), neededBy: '', reason: '', lines: [emptyLine] } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title="Ask for something to be bought" description="It goes for approval, then purchasing gets quotes and orders it." saveLabel="Send for approval" success="Request sent for approval" fieldNames={{ departmentId: 'department' }} onSave={async (v) => { const { id } = await api.post<{ id: string }>('/purchase-requests', { title: v.title, departmentId: idOf(v.department), neededBy: v.neededBy || null, reason: textOrNull(v.reason), lines: toLines(v.lines) }); refresh(); onAdded(id); }}>
      <TextField control={form.control} name="title" label="What do you need?" placeholder="Laptops for the new starters" required />
      <PickerField control={form.control} name="department" label="Department" source={recordSource('departments')} required className="half" />
      <DateField control={form.control} name="neededBy" label="Needed by" min={today()} className="half" />
      <LineItems control={form.control} />
      <TextAreaField control={form.control} name="reason" label="Why it’s needed" />
    </FormDrawer>
  );
}

export function PurchaseRequestsPage() {
  const go = useNavigate();
  const openNew = useOpenNew();
  const list = useListState('');
  const params = { status: list.values.status, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['purchase-requests', params], queryFn: () => api.get<PageOf<Request>>('/purchase-requests', params), placeholderData: keepPreviousData });
  const add = useCan()('purchases.request') && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Add request</Button>;
  return (
    <Page title="Purchase requests" description="Things people need the company to buy." actions={add}>
      <DataTable name="purchase-requests" columns={COLUMNS} query={query} list={list} noun={['request', 'requests']} searchPlaceholder="Search title or number" filterKeys={['status']} onRowClick={(r) => void go(`/purchasing/requests/${r.id}`)} filters={<FilterSelect label="Status" value={list.values.status} onChange={(status) => list.set({ status })} options={labels(REQUEST_STATUS)} />} empty={{ title: 'No requests yet', body: 'Ask for something and it goes to your manager first.', action: add }} />
      <RequestForm key={`new-${list.values.new}`} open={list.values.new === '1'} onClose={() => list.set({ new: null })} onAdded={(id) => openNew(`/purchasing/requests/${id}`)} />
    </Page>
  );
}

const quote = z.object({ vendor: requiredPick, amount, validUntil: optionalDay, note: optionalText(300) });
function QuoteForm({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(quote), defaultValues: { vendor: null as Option | null, amount: '', validUntil: '', note: '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Add a quote" saveLabel="Save quote" success="Quote saved" fieldNames={{ vendorId: 'vendor' }} onSave={(v) => api.post(`/purchase-requests/${id}/quotations`, { vendorId: idOf(v.vendor), amount: Number(v.amount), validUntil: v.validUntil || null, note: textOrNull(v.note) }).then(refresh)}>
      <PickerField control={form.control} name="vendor" label="Supplier" source={recordSource('vendors')} required />
      <TextField control={form.control} name="amount" label="Total price (₦)" inputMode="decimal" required className="half" />
      <DateField control={form.control} name="validUntil" label="Price good until" min={today()} className="half" />
      <TextAreaField control={form.control} name="note" label="Note" />
    </FormDrawer>
  );
}

const order = z.object({ vendor: requiredPick, expectedOn: optionalDay, terms: optionalText(1000), lines });
function OrderForm({ request: r, vendor, onClose }: { request: RequestRecord; vendor: Option | null; onClose: () => void }) {
  const refresh = useRefresh();
  const go = useNavigate();
  const form = useForm({ resolver: zodResolver(order), defaultValues: { vendor, expectedOn: r.neededBy ?? '', terms: '', lines: r.lines.map((l) => ({ name: l.name, quantity: String(l.quantity), unit: l.unit ?? '', price: String(l.price) })) } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Place an order" description="Change the prices to match the quote. Nothing is sent to the supplier from here." saveLabel="Place order" success="Order placed" fieldNames={{ vendorId: 'vendor' }} onSave={async (v) => { const { id } = await api.post<{ id: string }>(`/purchase-requests/${r.id}/order`, { vendorId: idOf(v.vendor), expectedOn: v.expectedOn || null, terms: textOrNull(v.terms), lines: toLines(v.lines) }); refresh(); void go(`/purchasing/orders/${id}`); }}>
      <PickerField control={form.control} name="vendor" label="Supplier" source={recordSource('vendors')} required className="half" />
      <DateField control={form.control} name="expectedOn" label="Expected on" min={today()} className="half" />
      <LineItems control={form.control} />
      <TextAreaField control={form.control} name="terms" label="Terms" placeholder="Payment within 30 days of delivery" />
    </FormDrawer>
  );
}

export function PurchaseRequestPage() {
  const { id = '' } = useParams();
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['purchase-requests', id], queryFn: () => api.get<RequestRecord>(`/purchase-requests/${id}`) });
  const [open, setOpen] = useState<'quote' | 'cancel' | { from: Quotation | null } | null>(null);
  return (
    <RecordView query={query}>
      {(r) => {
        const cheapest = Math.min(...r.quotations.map((q) => q.amount));
        return (
          <Page title={r.title} description={r.number} meta={<Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>} actions={<>{r.canCancel && <Button onClick={() => setOpen('cancel')}>Cancel request</Button>}{r.canOrder && <Button variant="primary" onClick={() => setOpen({ from: null })}>Place an order</Button>}</>}>
            <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
              <div className="space-y-5">
                <Panel title="Request"><DetailList items={[['Asked by', r.requestedBy], ['Department', r.department.name], ['Needed by', day(r.neededBy)]]} />{r.reason && <p className="mt-4 max-w-prose whitespace-pre-line text-ink-soft">{r.reason}</p>}</Panel>
                <Panel title="Items" flush><LineTable lines={r.lines} total={r.estimate} /></Panel>
                {(r.quotations.length > 0 || r.canQuote) && (
                  <Panel title="Quotes" action={r.canQuote && <Button size="sm" icon={<Plus />} onClick={() => setOpen('quote')}>Add quote</Button>} flush>
                    {r.quotations.length === 0 ? <p className="px-4 py-3 text-muted">None yet. Compare a few before ordering.</p> : (
                      <ul className="divide-y divide-line">
                        {r.quotations.map((q) => (
                          <li key={q.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                            <div className="min-w-40 flex-1"><p className="font-medium">{q.vendor.name}</p><p className="text-[13px] text-muted">{[q.validUntil && `good until ${day(q.validUntil)}`, q.note, `added by ${q.byName}`].filter(Boolean).join(', ')}</p></div>
                            {q.chosen ? <Badge tone="success">Ordered</Badge> : q.amount === cheapest && r.quotations.length > 1 && <Badge>Lowest</Badge>}
                            <span className="font-medium tabular-nums">{money(q.amount)}</span>
                            {r.canOrder && <Button size="sm" onClick={() => setOpen({ from: q })}>Order</Button>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                )}
                <Attachments subject="purchase_request" subjectId={id} />
              </div>
              <div className="space-y-5">
                {r.orders.length > 0 && <Panel title="Orders" flush><ul className="divide-y divide-line">{r.orders.map((o) => <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-3"><TitleCell to={`/purchasing/orders/${o.id}`} title={o.number} detail={`${o.vendor.name}, ${money(o.total)}`} /><Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge></li>)}</ul></Panel>}
                <ApprovalTrail approvals={r.approvals} />
              </div>
            </div>
            {open === 'quote' && <QuoteForm id={id} onClose={() => setOpen(null)} />}
            {open && typeof open === 'object' && <OrderForm request={r} vendor={optionOf(open.from?.vendor)} onClose={() => setOpen(null)} />}
            <ConfirmDialog open={open === 'cancel'} onOpenChange={() => setOpen(null)} title="Cancel this request?" body="Nothing will be bought for it." reasonLabel="Reason" confirmLabel="Cancel request" danger success="Request cancelled" onConfirm={(reason) => api.post(`/purchase-requests/${id}/cancel`, { reason }).then(refresh)} />
          </Page>
        );
      }}
    </RecordView>
  );
}
