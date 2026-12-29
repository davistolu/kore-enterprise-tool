import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Calculator, Download, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { type Column, DataTable } from '@kore/ui/components/data-display/data-table';
import { FigureStrip } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { DateField, PickerField, SelectField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import type { Option } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { amount, chosenDay, requiredPick, requiredText, wholeNumber } from '@kore/ui/lib/schemas';
import { api, download } from '@kore/ui/services/api';
import { ago, day, money } from '@kore/ui/utils/format';
import { ApprovalTrail } from '@/components/shared/approval-trail';
import { None, TitleCell } from '@/components/shared/cells';
import { RecordView } from '@/components/shared/record-view';
import { useOpenNew } from '@/hooks/use-open-new';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, today } from '@/lib/values';
import { PAYROLL_STATUS } from '@/lib/words';
import { employeeSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { PayslipDrawer } from './payslip';
import type { PayLine, Payslip, Run, RunRecord } from './types';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RUNS: Column<Run>[] = [
  { id: 'month', header: 'Month', cell: (r) => <TitleCell to={`/payroll/${r.id}`} title={r.name} detail={`Started by ${r.createdBy}`} /> },
  { id: 'people', header: 'People', align: 'right', cell: (r) => String(r.people) },
  { id: 'gross', header: 'Total pay', align: 'right', cell: (r) => money(r.gross) },
  { id: 'deductions', header: 'Taken off', align: 'right', cell: (r) => money(r.deductions) },
  { id: 'net', header: 'Take-home', align: 'right', cell: (r) => <span className="font-medium">{money(r.net)}</span> },
  { id: 'paid', header: 'Paid on', cell: (r) => (r.paidOn ? day(r.paidOn) : <None>Not yet</None>) },
  { id: 'status', header: 'Status', cell: (r) => <Badge tone={PAYROLL_STATUS[r.status].tone}>{PAYROLL_STATUS[r.status].label}</Badge> },
];

const start = z.object({ month: z.string(), year: wholeNumber(2020, 2100) });
function RunForm({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  const refresh = useRefresh();
  const now = today();
  const form = useForm({ resolver: zodResolver(start), defaultValues: { month: String(Number(now.slice(5, 7))), year: now.slice(0, 4) } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title="Start payroll" description="Works out everyone’s pay for the month from their salary. You can add extras and work it out again before sending it for approval." saveLabel="Start payroll" success="Payroll started" onSave={async (v) => { const { id } = await api.post<{ id: string }>('/payroll/runs', { month: Number(v.month), year: Number(v.year) }); refresh(); onAdded(id); }}>
      <SelectField control={form.control} name="month" label="Month" options={MONTHS.map((label, i) => ({ value: String(i + 1), label }))} className="half" />
      <TextField control={form.control} name="year" label="Year" inputMode="numeric" className="half" />
    </FormDrawer>
  );
}
export function PayrollPage() {
  const go = useNavigate();
  const openNew = useOpenNew();
  const list = useListState('');
  const params = { page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['payroll', 'runs', params], queryFn: () => api.get<PageOf<Run>>('/payroll/runs', params), placeholderData: keepPreviousData });
  const add = useCan()('payroll.manage') && <Button variant="primary" icon={<Plus />} onClick={() => list.set({ new: '1' })}>Start payroll</Button>;
  return (
    <Page title="Payroll" description="One for each month. It’s worked out, checked, approved, then paid with your bank." actions={add}>
      <DataTable name="payroll" columns={RUNS} query={query} list={list} noun={['month', 'months']} onRowClick={(r) => void go(`/payroll/${r.id}`)} empty={{ title: 'No payroll yet', body: 'Set salaries first, then start the month.', action: add }} />
      <RunForm key={`new-${list.values.new}`} open={list.values.new === '1'} onClose={() => list.set({ new: null })} onAdded={(id) => openNew(`/payroll/${id}`)} />
    </Page>
  );
}

const extra = z.object({ employee: requiredPick, kind: z.string(), name: requiredText(80), amount });
function ExtraForm({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(extra), defaultValues: { employee: null as Option | null, kind: 'EARNING', name: '', amount: '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Add an extra" description="For this month only, such as a bonus or a loan repayment. Work out the pay again afterwards." saveLabel="Add extra" success="Extra added" fieldNames={{ employeeId: 'employee' }} onSave={(v) => api.post(`/payroll/runs/${id}/extras`, { employeeId: idOf(v.employee), kind: v.kind, name: v.name, amount: Number(v.amount) }).then(refresh)}>
      <PickerField control={form.control} name="employee" label="Employee" source={employeeSource} required />
      <SelectField control={form.control} name="kind" label="Which way" options={[{ value: 'EARNING', label: 'Added to pay' }, { value: 'DEDUCTION', label: 'Taken off' }]} className="half" />
      <TextField control={form.control} name="amount" label="Amount (₦)" inputMode="decimal" required className="half" />
      <TextField control={form.control} name="name" label="What for" placeholder="December bonus" required />
    </FormDrawer>
  );
}

const paid = z.object({ paidOn: chosenDay });
function PaidForm({ run: r, onClose }: { run: RunRecord; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(paid), defaultValues: { paidOn: today() } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={`Record ${r.name} as paid`} description={`This doesn’t move any money. Pay ${money(r.net)} with your bank first. Everyone then gets their payslip.`} saveLabel="Record as paid" success="Payroll recorded as paid" onSave={(v) => api.post(`/payroll/runs/${r.id}/paid`, v).then(refresh)}>
      <DateField control={form.control} name="paidOn" label="Date paid" max={today()} required />
    </FormDrawer>
  );
}

const SLIPS: Column<Payslip>[] = [
  { id: 'name', header: 'Name', cell: (s) => <span className="font-medium">{s.name}<span className="block text-[13px] font-normal text-muted">{s.staffNumber}</span></span> },
  { id: 'department', header: 'Department', cell: (s) => s.department },
  { id: 'basic', header: 'Basic pay', align: 'right', cell: (s) => money(s.basic) },
  { id: 'gross', header: 'Total pay', align: 'right', cell: (s) => money(s.gross) },
  { id: 'deductions', header: 'Taken off', align: 'right', cell: (s) => money(s.deductions) },
  { id: 'net', header: 'Take-home', align: 'right', cell: (s) => <span className="font-medium">{money(s.net)}</span> },
];
const Parts = ({ lines }: { lines: PayLine[] }) => <dl className="divide-y divide-line">{lines.map((p) => <div key={p.name} className="flex justify-between gap-4 px-4 py-2.5"><dt>{p.name}</dt><dd className="tabular-nums">{money(p.amount)}</dd></div>)}</dl>;

export function PayrollRunPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const refresh = useRefresh();
  const list = useListState('');
  const [open, setOpen] = useState<'extra' | 'submit' | 'paid' | null>(null);
  const [slip, setSlip] = useState<Payslip | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['payroll', 'runs', id], queryFn: () => api.get<RunRecord>(`/payroll/runs/${id}`) });
  const params = { search: list.search, page: list.page, pageSize: list.pageSize };
  const slips = useQuery({ queryKey: ['payroll', 'runs', id, 'payslips', params], queryFn: () => api.get<PageOf<Payslip>>(`/payroll/runs/${id}/payslips`, params), placeholderData: keepPreviousData });
  const act = async (name: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    try {
      await work();
      if (done) toast.success(done);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };
  return (
    <RecordView query={query}>
      {(r) => {
        const stopped = r.problems.some((p) => p.stop);
        return (
          <Page
            title={`${r.name} payroll`} description={r.calculatedAt ? `Worked out ${ago(r.calculatedAt)}` : undefined} meta={<Badge tone={PAYROLL_STATUS[r.status].tone}>{PAYROLL_STATUS[r.status].label}</Badge>}
            actions={
              <>
                {can('payroll.pay') && ['APPROVED', 'PAID'].includes(r.status) && <Button icon={<Download />} loading={busy === 'bank'} onClick={() => void act('bank', () => download(`/payroll/runs/${id}/bank`))}>Bank list</Button>}
                {r.canEdit && <><Button onClick={() => setOpen('extra')}>Add extra</Button><Button icon={<Calculator />} loading={busy === 'calc'} onClick={() => void act('calc', () => api.post(`/payroll/runs/${id}/calculate`), 'Pay worked out again')}>Work out again</Button><Button variant="primary" disabled={stopped} title={stopped ? 'Fix the problems first' : undefined} onClick={() => setOpen('submit')}>Send for approval</Button></>}
                {r.canPay && <Button variant="primary" onClick={() => setOpen('paid')}>Record as paid</Button>}
              </>
            }
          >
            <div className="space-y-5">
              <FigureStrip items={[{ label: 'People', value: r.people }, { label: 'Total pay', value: money(r.gross) }, { label: 'Taken off', value: money(r.deductions) }, { label: 'Take-home', value: money(r.net), note: r.paidOn ? `Paid ${day(r.paidOn)}, recorded by ${r.paidBy}` : undefined }]} />
              {r.problems.length > 0 && (
                <section className={`rounded-lg border px-4 py-3 ${stopped ? 'border-danger/30 bg-danger-wash' : 'border-warning/30 bg-warning-wash'}`}>
                  <h2 className={`flex items-center gap-2 font-medium ${stopped ? 'text-danger' : 'text-warning'}`}><TriangleAlert className="size-4" /> {stopped ? 'Fix these before sending for approval' : 'Check these'}</h2>
                  <ul className="mt-2 space-y-1">{r.problems.map((p, i) => <li key={i}>{p.employeeId && <Link className="font-medium underline-offset-2 hover:underline" to={`/payroll/salaries?open=${p.employeeId}`}>{p.name}</Link>} {p.text}</li>)}</ul>
                </section>
              )}
              <div className="grid items-start gap-5 xl:grid-cols-3">
                <Panel title="Added to pay" flush><Parts lines={r.parts.filter((p) => p.kind === 'EARNING')} /></Panel>
                <Panel title="Taken off" flush>{r.parts.some((p) => p.kind === 'DEDUCTION') ? <Parts lines={r.parts.filter((p) => p.kind === 'DEDUCTION')} /> : <p className="px-4 py-3 text-muted">Nothing.</p>}</Panel>
                <div className="space-y-5">
                  <ApprovalTrail approvals={r.approvals} />
                  <Panel title="Extras this month" flush>
                    {r.extras.length === 0 ? <p className="px-4 py-3 text-muted">None.</p> : <ul className="divide-y divide-line">{r.extras.map((x) => <li key={x.id} className="flex items-center gap-3 px-4 py-2.5"><span className="min-w-0 flex-1">{x.employee.name}<span className="block text-[13px] text-muted">{x.name}, added by {x.byName}</span></span><span className="tabular-nums">{x.kind === 'DEDUCTION' && '-'}{money(x.amount)}</span>{r.canEdit && <Button variant="ghost" size="icon-sm" aria-label={`Remove ${x.name}`} loading={busy === x.id} icon={<Trash2 />} onClick={() => void act(x.id, () => api.delete(`/payroll/runs/${id}/extras/${x.id}`), 'Extra removed')} />}</li>)}</ul>}
                  </Panel>
                </div>
              </div>
              <DataTable name="payslips" columns={SLIPS} query={slips} list={list} noun={['payslip', 'payslips']} searchPlaceholder="Search name" onRowClick={setSlip} empty={{ title: 'Nobody is in this payroll', body: 'Set salaries, then work it out again.' }} />
            </div>
            {open === 'extra' && <ExtraForm id={id} onClose={() => setOpen(null)} />}
            {open === 'paid' && <PaidForm run={r} onClose={() => setOpen(null)} />}
            <ConfirmDialog open={open === 'submit'} onOpenChange={() => setOpen(null)} title="Send for approval?" body={`${r.people} people, ${money(r.net)} take-home. It can’t be changed while it waits.`} confirmLabel="Send for approval" success="Sent for approval" onConfirm={() => api.post(`/payroll/runs/${id}/submit`).then(refresh)} />
            {slip && <PayslipDrawer slip={slip} title={`${slip.name}, ${r.name}`} onClose={() => setSlip(null)} />}
          </Page>
        );
      }}
    </RecordView>
  );
}
