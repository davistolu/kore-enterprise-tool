import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addYears, format } from 'date-fns';
import { Ban, Copy, ExternalLink, Printer as PrinterIcon, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { DEVICE_STATES } from '@kore/contracts';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { FieldShell } from '@kore/ui/components/forms/fields';
import { Button } from '@kore/ui/components/ui/button';
import { DatePicker } from '@kore/ui/components/ui/date-picker';
import { Badge, Panel, Skeleton } from '@kore/ui/components/ui/display';
import { NativeSelect } from '@kore/ui/components/ui/input';
import { api } from '@kore/ui/services/api';
import { ago, day, dayTime } from '@kore/ui/utils/format';
import { Simulated } from '@/features/cards/card-panel';
import type { Employee } from '@/features/people/types';
import { useCan } from '@/hooks/use-session';
import type { Page as PageOf } from '@/types/api';
import { type IdCard, idCardState, PRINT_STATUS, type Printer } from './types';

const waiting = (c: IdCard | undefined) => c?.lastPrint?.status === 'PENDING' || c?.lastPrint?.status === 'PROCESSING';

function useRefresh() {
  const client = useQueryClient();
  return () => {
    for (const key of ['id-cards', 'print-jobs', 'audit-logs']) void client.invalidateQueries({ queryKey: [key] });
  };
}

/** Exactly what will be printed: the server draws both from the same picture. */
function Side({ card, side, label }: { card: IdCard; side: 'FRONT' | 'BACK'; label: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  return (
    <figure className="min-w-0 flex-1">
      <div className="relative aspect-[638/1012] overflow-hidden rounded-[5.5%/3.5%] shadow-pop">
        {state === 'loading' && <Skeleton className="absolute inset-0 rounded-none" />}
        {state === 'failed' ? <p className="grid h-full place-items-center bg-sunken p-4 text-center text-[13px] text-muted">The picture didn’t load. Check that {card.employee.firstName} still has a passport photo.</p> : (
          <img src={`/api/v1/id-cards/${card.id}/picture/${side}?v=${card.employee.photoAt ?? ''}`} alt={side === 'FRONT' ? `Front of ${card.name}’s ID card` : 'Back of the ID card'} className="h-full w-full" onLoad={() => setState('ready')} onError={() => setState('failed')} />
        )}
      </div>
      <figcaption className="mt-2 text-center text-[13px] text-muted">{label}</figcaption>
    </figure>
  );
}

function PrintDialog({ card, onClose }: { card: IdCard; onClose: () => void }) {
  const refresh = useRefresh();
  const { data: printers, error } = useQuery({ queryKey: ['print-jobs', 'printers'], queryFn: () => api.get<Printer[]>('/print-jobs/printers') });
  const [picked, setPicked] = useState<string | null>(null);
  const [copies, setCopies] = useState(1);
  // The printer where they work, if there is one.
  const printer = printers?.find((p) => p.id === picked) ?? printers?.find((p) => p.branch.id === card.employee.branch.id) ?? printers?.[0];
  const print = async () => {
    if (!printer) throw new Error('There is no printer to send it to yet.');
    await api.post(`/id-cards/${card.id}/print`, { deviceId: printer.id, copies });
    refresh();
  };
  return (
    <ConfirmDialog
      open onOpenChange={onClose} title={`Print ${card.name}’s ID card`} confirmLabel="Print" success="Sent to the printer" onConfirm={print}
      body={error ? <p className="text-danger">{(error as Error).message}</p> : !printers ? <Skeleton className="h-24" /> : !printers.length ? <p>No office has a card printer yet. Connect one to an office server, and it will show up here.</p> : (
        <div className="space-y-4 text-ink">
          <FieldShell id="printer" label="Printer"><NativeSelect id="printer" value={printer?.id} onChange={(e) => setPicked(e.target.value)}>{printers.map((p) => <option key={p.id} value={p.id}>{p.name}, {p.branch.name}{p.simulated && !/simulated/i.test(p.name) ? ' (simulated)' : ''}</option>)}</NativeSelect></FieldShell>
          <FieldShell id="copies" label="Copies"><NativeSelect id="copies" value={copies} onChange={(e) => setCopies(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</NativeSelect></FieldShell>
          {printer && printer.state !== 'READY' && printer.state !== 'BUSY' && <p className="rounded-md bg-warning-wash px-3 py-2 text-warning">This printer is {DEVICE_STATES[printer.state].toLowerCase()}. The card will print once it’s ready.</p>}
          {printer?.simulated && <p className="rounded-md bg-info-wash px-3 py-2 text-info">This is a pretend printer. It saves a picture on the office computer and no card comes out.</p>}
          {!card.phonesCanOpen && <p className="rounded-md bg-warning-wash px-3 py-2 text-warning">The QR code points to this computer only, so phones can’t open it yet. Print real cards after Korè Enterprise has its own web address.</p>}
        </div>
      )}
    />
  );
}

function MakeDialog({ employee: e, replacing, onClose }: { employee: Pick<Employee, 'id' | 'firstName'>; replacing: boolean; onClose: () => void }) {
  const refresh = useRefresh();
  const [until, setUntil] = useState<string | null>(format(addYears(new Date(), 2), 'yyyy-MM-dd'));
  const make = async () => {
    if (!until) throw new Error('Choose the last day the card is good for.');
    await api.post('/id-cards', { employeeId: e.id, validUntil: until });
    refresh();
  };
  return (
    <ConfirmDialog
      open onOpenChange={onClose} title={replacing ? `Make ${e.firstName} a new ID card?` : `Make ${e.firstName}’s ID card`} confirmLabel="Make card" success="ID card made" onConfirm={make}
      body={
        <div className="space-y-4">
          {replacing && <p>The QR code on the old card will say it was cancelled, starting now.</p>}
          <FieldShell id="until" label="Good until" className="text-ink"><DatePicker id="until" value={until} onChange={setUntil} min={format(new Date(), 'yyyy-MM-dd')} /></FieldShell>
        </div>
      }
    />
  );
}

export function IdCardDetails({ card: c }: { card: IdCard }) {
  const can = useCan();
  const refresh = useRefresh();
  const [ask, setAsk] = useState<'print' | 'make' | 'cancel' | null>(null);
  const state = idCardState(c);
  const manage = can('cards.manage');
  const p = c.lastPrint;
  return (
    <div className="@container space-y-5">
      {c.changed.length > 0 && (
        <p className="rounded-md bg-warning-wash px-3 py-2.5 text-warning">{c.employee.firstName}’s {c.changed.join(' and ')} on this card {c.changed.length > 1 ? 'don’t' : 'doesn’t'} match their record. Make a new card to bring it up to date.</p>
      )}
      <div className="flex flex-col gap-6 @xl:flex-row">
        <div className="flex w-full max-w-md shrink-0 gap-4 @xl:w-96"><Side key={`f${c.id}${c.employee.photoAt}`} card={c} side="FRONT" label="Front" /><Side key={`b${c.id}`} card={c} side="BACK" label="Back" /></div>
        <div className="min-w-0 flex-1 space-y-4">
          <DetailList className="grid-cols-1 sm:grid-cols-1 xl:grid-cols-1" items={[['Status', <Badge key="s" tone={state.tone}>{state.label}</Badge>], ...(c.statusReason ? [['Reason', c.statusReason] as [string, string]] : []), ['Good until', day(c.validUntil)], ['Made', `${dayTime(c.createdAt)} by ${c.issuedBy}`], ['Printing', p ? <span key="p"><span className="flex flex-wrap items-center gap-2"><Badge tone={PRINT_STATUS[p.status].tone}>{PRINT_STATUS[p.status].label}</Badge> {ago(p.finishedAt ?? p.createdAt)} {p.simulated && <Simulated />}</span>{p.detail && <span className="mt-1 block text-[13px] text-muted">{p.detail}</span>}</span> : 'Not printed yet']]} />
          {c.status === 'ACTIVE' && (
            <div className="flex flex-wrap gap-2">
              {manage && !c.expired && <Button size="sm" variant="primary" icon={<PrinterIcon />} disabled={waiting(c)} onClick={() => setAsk('print')}>{p?.status === 'COMPLETED' ? 'Print again' : 'Print'}</Button>}
              {manage && <Button size="sm" icon={<RefreshCw />} onClick={() => setAsk('make')}>Make a new one</Button>}
              {manage && <Button size="sm" icon={<Ban />} className="text-danger" onClick={() => setAsk('cancel')}>Cancel card</Button>}
            </div>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            <a href={new URL(c.checkUrl).pathname} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-brand hover:underline"><ExternalLink className="size-3.5" /> See what scanning it shows</a>
            <button type="button" className="inline-flex items-center gap-1.5 text-brand hover:underline" onClick={() => void navigator.clipboard.writeText(c.checkUrl).then(() => toast.success('Link copied'), () => toast.error('The link couldn’t be copied.'))}><Copy className="size-3.5" /> Copy the QR code’s link</button>
          </div>
        </div>
      </div>
      {ask === 'print' && <PrintDialog card={c} onClose={() => setAsk(null)} />}
      {ask === 'make' && <MakeDialog employee={c.employee} replacing onClose={() => setAsk(null)} />}
      {ask === 'cancel' && <ConfirmDialog open onOpenChange={() => setAsk(null)} title="Cancel this ID card?" body="Anyone who scans it will be told it was cancelled. Their staff card for doors and attendance isn’t affected." confirmLabel="Cancel card" danger reasonLabel="Reason" success="ID card cancelled" onConfirm={(reason) => api.post(`/id-cards/${c.id}/cancel`, { reason }).then(refresh)} />}
    </div>
  );
}

export function EmployeeIdCard({ employee: e }: { employee: Employee }) {
  const can = useCan();
  const [making, setMaking] = useState(false);
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['id-cards', 'of', e.id], queryFn: () => api.get<PageOf<IdCard>>('/id-cards', { employeeId: e.id, status: 'ACTIVE' }), refetchInterval: (q) => (waiting(q.state.data?.data[0]) ? 3_000 : false) });
  const card = data?.data[0];
  const may = can('cards.manage') && e.status !== 'LEFT' && e.photoAt;
  return (
    <Panel title="ID card">
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : isPending ? <Skeleton className="h-64" /> : card ? <IdCardDetails card={card} /> : (
        <EmptyState title="No ID card" body={e.status === 'LEFT' ? 'People who have left don’t have one.' : e.photoAt ? 'Make one with their photo, name, department and staff number.' : 'Add a passport photo first. It goes on the card.'} action={may && <Button variant="primary" onClick={() => setMaking(true)}>Make ID card</Button>} />
      )}
      {making && <MakeDialog employee={e} replacing={false} onClose={() => setMaking(false)} />}
    </Panel>
  );
}
