import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { DetailList } from '@kore/ui/components/data-display/details';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { ago, dayTime, plural } from '@kore/ui/utils/format';
import { CLOUD, EVENT_NAMES } from '@/labels';
import { Table } from '@/table';
import type { SyncPage as Sync } from '@/types';

export function SyncPage() {
  const client = useQueryClient();
  const { data: s, error, refetch } = useQuery({ queryKey: ['sync'], queryFn: () => api.get<Sync>('/sync'), refetchInterval: 10_000 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const now = () => toast.promise(api.post('/sync/now').then(() => client.invalidateQueries({ queryKey: ['sync'] })), { loading: 'Checking…', success: 'Up to date', error: (e: Error) => e.message });
  return (
    <Page title="Sending and receiving" description="What this office records is saved here first, then sent to Korè Enterprise." actions={<Button icon={<RefreshCw />} onClick={now}>Check now</Button>}>
      <div className="space-y-5">
        <Panel><DetailList className="lg:grid-cols-4 xl:grid-cols-4" items={[['Korè Enterprise', s && <Badge tone={CLOUD[s.state].tone}>{CLOUD[s.state].label}</Badge>], ['Last in step', s?.lastSyncAt && `${dayTime(s.lastSyncAt)} (${ago(s.lastSyncAt)})`], ['Waiting to be sent', s && (s.count ? `${plural(s.count, 'event')}, oldest ${ago(s.oldestAt!)}` : 'Nothing')], ['Not accepted', s && (s.refused ? <span className="text-danger">{plural(s.refused, 'event')}</span> : 'None')]]} />
          {s?.detail && s.state !== 'CONNECTED' && <p className="mt-4 text-ink-soft">{s.detail}</p>}
        </Panel>
        <Table
          head={['Waiting', 'Happened', 'Tries', 'Last problem']} rows={s?.waiting} empty={<EmptyState title="Nothing is waiting" body="Everything recorded here has reached Korè Enterprise." />}
          row={(w) => <tr key={w.id}><td className="font-medium">{EVENT_NAMES[w.kind] ?? w.kind} {!!w.refused && <Badge tone="danger">Not accepted</Badge>}</td><td>{dayTime(w.at)}</td><td>{w.tries}</td><td>{w.error ?? <span className="text-muted">None</span>}</td></tr>}
        />
      </div>
    </Page>
  );
}
