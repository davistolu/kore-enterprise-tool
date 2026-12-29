import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { api, download } from '@kore/ui/services/api';
import { day, money } from '@kore/ui/utils/format';
import { PanelView } from '@/components/shared/record-view';
import type { PayLine, Payslip } from './types';

function Lines({ title, lines, total }: { title: string; lines: PayLine[]; total: number }) {
  return (
    <section>
      <h3 className="mb-1 font-medium">{title}</h3>
      <dl className="divide-y divide-line border-y border-line">
        {lines.map((l) => <div key={l.name} className="flex justify-between gap-4 py-2"><dt>{l.name}</dt><dd className="tabular-nums">{money(l.amount)}</dd></div>)}
        <div className="flex justify-between gap-4 py-2 font-medium"><dt>Total</dt><dd className="tabular-nums">{money(total)}</dd></div>
      </dl>
    </section>
  );
}

export function PayslipDrawer({ slip: s, title, onClose }: { slip: Payslip; title: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await download(`/payslips/${s.id}/pdf`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <Drawer open onOpenChange={onClose} title={title} description={[s.staffNumber, s.position, s.department].filter(Boolean).join(', ')} footer={<Button icon={<Download />} loading={busy} onClick={() => void save()}>Download PDF</Button>}>
      <p className="text-[13px] text-muted">Take-home pay</p>
      <p className="mb-6 text-3xl font-semibold tabular-nums">{money(s.net)}</p>
      <div className="space-y-6"><Lines title="Pay" lines={s.lines.filter((l) => l.kind === 'EARNING')} total={s.gross} /><Lines title="Taken off" lines={s.lines.filter((l) => l.kind === 'DEDUCTION')} total={s.deductions} /></div>
    </Drawer>
  );
}

type Mine = Payslip & { month: string; paidOn: string | null };
export function MyPayPage() {
  const query = useQuery({ queryKey: ['payslips', 'mine'], queryFn: () => api.get<Mine[]>('/payslips/mine') });
  const [open, setOpen] = useState<Mine | null>(null);
  return (
    <Page title="My pay" description="Your payslips. Only you and payroll staff can see them.">
      <PanelView query={query}>
        {(rows) => rows.length === 0 ? <div className="rounded-lg border border-line bg-surface"><EmptyState title="No payslips yet" body="They appear here once salaries are paid." /></div> : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {rows.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => setOpen(s)} className="flex w-full flex-wrap items-center gap-x-8 gap-y-1 px-4 py-3.5 text-left hover:bg-sunken">
                  <span className="min-w-40 flex-1"><span className="block font-medium">{s.month}</span><span className="block text-[13px] text-muted">Paid {day(s.paidOn)}</span></span>
                  <span className="text-right text-[13px] text-muted">Pay <span className="ml-1 text-ink tabular-nums">{money(s.gross)}</span></span>
                  <span className="text-right text-[13px] text-muted">Taken off <span className="ml-1 text-ink tabular-nums">{money(s.deductions)}</span></span>
                  <span className="min-w-32 text-right text-base font-semibold tabular-nums">{money(s.net)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PanelView>
      {open && <PayslipDrawer slip={open} title={open.month} onClose={() => setOpen(null)} />}
    </Page>
  );
}
