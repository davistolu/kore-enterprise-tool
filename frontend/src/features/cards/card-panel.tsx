import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, ShieldAlert } from 'lucide-react';
import { BASIC_CARD_WARNING, type CardTechnology, CARD_TECHNOLOGIES, showUid } from '@kore/contracts';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { Button } from '@kore/ui/components/ui/button';
import { Checkbox } from '@kore/ui/components/ui/controls';
import { Badge, Skeleton, type Tone } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { ago, dayTime } from '@kore/ui/utils/format';
import { useCan } from '@/hooks/use-session';
import type { Ref } from '@/types/api';

export interface Card {
  id: string;
  uid: string;
  technology: CardTechnology;
  status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
  statusReason: string | null;
  simulated: boolean;
  assurance: 'BASIC' | 'STRONG';
  registeredAt: string;
  registeredBy: string;
  registeredIn: string | null;
  validUntil: string | null;
  employee: { id: string; firstName: string; lastName: string; staffNumber: string; status: string; department: Ref; branch: Ref };
}
export const CARD_STATUS: Record<Card['status'], { label: string; tone: Tone }> = { ACTIVE: { label: 'Working', tone: 'success' }, SUSPENDED: { label: 'Suspended', tone: 'warning' }, REVOKED: { label: 'Cancelled', tone: 'neutral' } };
export const Simulated = () => <Badge tone="info">Simulated</Badge>;

interface Delivery { serverId: string; office: string; changedAt: string; reached: boolean; lastSeenAt: string | null; doorsWaiting: string[] }

const ACTIONS = {
  SUSPENDED: { label: 'Suspend', title: 'Suspend this card?', body: 'It stops working until you turn it back on. Use this when a card is missing but may turn up.', success: 'Card suspended' },
  ACTIVE: { label: 'Turn back on', title: 'Turn this card back on?', body: 'It will work again at the office.', success: 'Card turned back on' },
  REVOKED: { label: 'Cancel for good', title: 'Cancel this card for good?', body: 'It can’t be turned back on. To use the same card again, register it at the office.', success: 'Card cancelled' },
} as const;

/** One card: what it is, whether every office has the latest change, and what can be done with it. */
export function CardDetails({ id }: { id: string }) {
  const can = useCan();
  const client = useQueryClient();
  const [to, setTo] = useState<Card['status'] | null>(null);
  const [alsoIdCard, setAlso] = useState(true);
  // Offices confirm a few seconds after a change, so this checks again while one is waiting.
  const { data: c, isPending, error, refetch } = useQuery({ queryKey: ['cards', id], queryFn: () => api.get<Card & { offices: Delivery[] }>(`/cards/${id}`), refetchInterval: (q) => (q.state.data?.offices.some((o) => !o.reached || o.doorsWaiting.length) ? 5_000 : false) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isPending) return <Skeleton className="h-48" />;
  const refresh = () => {
    for (const key of ['cards', 'id-cards', 'employees', 'audit-logs']) void client.invalidateQueries({ queryKey: [key] });
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={CARD_STATUS[c.status].tone}>{CARD_STATUS[c.status].label}</Badge>
        {c.simulated && <Simulated />}
        {can('cards.manage') && c.status !== 'REVOKED' && (
          <span className="ml-auto flex gap-2">
            {c.status === 'ACTIVE' ? <Button size="sm" onClick={() => setTo('SUSPENDED')}>Suspend</Button> : <Button size="sm" onClick={() => setTo('ACTIVE')}>Turn back on</Button>}
            <Button size="sm" className="text-danger" onClick={() => setTo('REVOKED')}>Cancel for good</Button>
          </span>
        )}
      </div>
      {c.statusReason && c.status !== 'ACTIVE' && <p className="text-ink-soft">Reason: {c.statusReason}</p>}
      <DetailList className="xl:grid-cols-2" items={[['Card number', <span key="u" className="tabular-nums">{showUid(c.uid)}</span>], ['Type', CARD_TECHNOLOGIES[c.technology].label], ['Given out', `${dayTime(c.registeredAt)} by ${c.registeredBy}`], ['Where', c.registeredIn]]} />
      {c.assurance === 'BASIC' && <p className="flex gap-2 rounded-md bg-warning-wash px-3 py-2.5 text-[13px] text-warning"><ShieldAlert className="size-4 shrink-0" /> {BASIC_CARD_WARNING}</p>}
      {c.offices.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-[13px] font-medium">Has the office been told?</h3>
          <ul className="divide-y divide-line rounded-md border border-line">
            {c.offices.map((o) => (
              <li key={o.serverId} className="flex items-start gap-2.5 px-3 py-2.5">
                {o.reached && !o.doorsWaiting.length ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <Clock className="mt-0.5 size-4 shrink-0 text-warning" />}
                <span>{o.office}<span className="block text-[13px] text-muted">{o.reached ? (o.doorsWaiting.length ? `The office has it, but its doors don’t yet. Waiting for ${o.doorsWaiting.join(', ')}.` : 'Has the latest change') : `Waiting since ${dayTime(o.changedAt)}. ${o.lastSeenAt ? `Last connected ${ago(o.lastSeenAt)}.` : 'Not connected yet.'} The card may still work there until it reconnects.`}</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {to && <ConfirmDialog open onOpenChange={() => setTo(null)} title={ACTIONS[to].title} body={<>{ACTIONS[to].body}{to === 'REVOKED' && <label className="mt-4 flex items-start gap-2.5 text-ink"><Checkbox checked={alsoIdCard} onCheckedChange={(v) => setAlso(v === true)} className="mt-0.5" /><span>Also cancel their printed ID card<span className="block text-[13px] text-muted">Leave this on if the photo and QR code are on the same card.</span></span></label>}</>} confirmLabel={ACTIONS[to].label} danger={to !== 'ACTIVE'} reasonLabel="Reason" success={ACTIONS[to].success} onConfirm={(reason) => api.post(`/cards/${id}/status`, { to, reason, alsoIdCard }).then(refresh)} />}
    </div>
  );
}
