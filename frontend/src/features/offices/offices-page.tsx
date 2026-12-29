import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { FigureStrip } from '@kore/ui/components/data-display/details';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Skeleton } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { ago, plural } from '@kore/ui/utils/format';
import { useCan } from '@/hooks/use-session';
import { AddOffice, useNewCode } from './pairing';
import type { Office } from './types';

export function OfficeState({ office: o }: { office: Office }) {
  if (o.status === 'REVOKED') return <Badge>Removed</Badge>;
  if (o.status === 'WAITING') return <Badge tone="info">Waiting to be connected</Badge>;
  return o.online ? <Badge tone="success">Online</Badge> : <Badge tone="danger">Offline</Badge>;
}

export function OfficesPage() {
  const can = useCan();
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const code = useNewCode();
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['offices'], queryFn: () => api.get<Office[]>('/offices'), refetchInterval: 15_000 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const live = data?.filter((o) => o.status !== 'REVOKED');
  const add = can('offices.manage') && <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Add office server</Button>;
  const sum = (f: (o: Office) => number) => live?.reduce((n, o) => n + f(o), 0);
  const waiting = (o: Office) => (o.health?.waiting ? `${plural(o.health.waiting, 'event')} not sent yet` : null);
  return (
    <Page title="Office servers" description="The computer at each branch that runs attendance, cards and doors." actions={add}>
      <div className="space-y-5">
        <FigureStrip items={[{ label: 'Office servers', value: live?.length }, { label: 'Online', value: live?.filter((o) => o.online).length }, { label: 'Offline', value: live?.filter((o) => o.status === 'ACTIVE' && !o.online).length }, { label: 'Devices', value: sum((o) => o.devices) }, { label: 'Clashes to settle', value: sum((o) => o.problems) }]} />
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full">
            <thead><tr className="border-b border-line bg-sunken text-left text-[13px] text-muted">{['Server', 'Branch', 'Status', 'Last heard from', 'Devices', 'Up to date', 'Needs attention'].map((h) => <th key={h} className="px-4 py-2.5 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {isPending && [0, 1, 2].map((i) => <tr key={i} className="border-b border-line">{Array.from({ length: 7 }, (_, j) => <td key={j} className="px-4 py-3.5"><Skeleton className="h-4 w-24" /></td>)}</tr>)}
              {data?.map((o) => (
                <tr key={o.id} className="border-b border-line last:border-0 hover:bg-sunken">
                  <td className="px-4 py-2.5"><Link to={`/offices/${o.id}`} className="font-medium hover:underline">{o.name}</Link>{o.hostName && <span className="block text-[13px] text-muted">{o.hostName}</span>}</td>
                  <td className="px-4">{o.branch.name}</td><td className="px-4"><OfficeState office={o} /></td><td className="px-4">{o.lastSeenAt ? ago(o.lastSeenAt) : <span className="text-muted">Never</span>}</td><td className="px-4">{o.devices}</td>
                  <td className="px-4">{o.status !== 'ACTIVE' ? '' : o.upToDate ? 'Yes' : <span className="text-warning">{plural(o.changesWaiting, 'change')} waiting</span>}</td>
                  <td className="px-4">{o.alerts.map((a) => <span key={a.key} className="block text-danger">It {a.text}</span>)}{[o.problems ? plural(o.problems, 'clash', 'clashes') : null, waiting(o)].filter(Boolean).join(', ') || (!o.alerts.length && <span className="text-muted">Nothing</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.length === 0 && <EmptyState title="No office servers yet" body="Add one for each branch that needs card readers, attendance or doors." action={add} />}
        </div>
      </div>
      <AddOffice key={String(adding)} open={adding} onClose={() => setAdding(false)} onSaved={(p) => { code.setPairing(p); void client.invalidateQueries({ queryKey: ['offices'] }); }} />
      {code.dialog}
    </Page>
  );
}
