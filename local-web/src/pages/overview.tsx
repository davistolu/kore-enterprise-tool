import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { DetailList, FigureStrip } from '@kore/ui/components/data-display/details';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { ago, clockTime, plural } from '@kore/ui/utils/format';
import { useLive } from '@/app/live';
import { CLOUD, DeviceStateBadge, PUNCH_LABEL, Simulated } from '@/labels';
import type { Overview, Recent } from '@/types';

export function OverviewPage() {
  const { data: o, error, refetch } = useQuery({ queryKey: ['overview'], queryFn: () => api.get<Overview>('/overview'), refetchInterval: 30_000 });
  const recent = useQuery({ queryKey: ['attendance', 'recent'], queryFn: () => api.get<Recent[]>('/attendance/recent') });
  const refused = useLive((s) => s.taps).filter((t) => t.kind === 'refused').slice(0, 5);
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const a = o?.attendance;
  const trouble = o && [
    ...o.emergency.map((d) => (d.mode === 'LOCKED' ? `${d.name} is locked down. No card opens it.` : `${d.name} is open to everyone.`)),
    !o.bridge.online && 'The Device Bridge isn’t running, so card readers don’t work.',
    ...o.devices.filter((d) => d.enabled && (d.state === 'OFFLINE' || d.state === 'ERROR')).map((d) => `${d.name}: ${d.detail ?? 'not connected'}.`),
    o.sync.refused > 0 && `${plural(o.sync.refused, 'event')} couldn’t be accepted by Korè Enterprise.`,
    o.machine.diskPercent !== null && o.machine.diskPercent >= 90 && 'This computer’s storage is nearly full.',
  ].filter((x): x is string => !!x);
  return (
    <Page title="Overview" description={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}>
      <div className="space-y-5">
        {!!trouble?.length && <ul role="alert" className="space-y-1 rounded-md bg-warning-wash px-4 py-3 text-warning">{trouble.map((t) => <li key={t}>{t}</li>)}</ul>}
        <FigureStrip items={[{ label: 'People here now', value: a?.here }, { label: 'Not in yet', value: a?.expected }, { label: 'Late', value: a?.late }, { label: 'Absent', value: a?.absent }, { label: 'Everyone at this office', value: a?.people }]} />
        <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
          <Panel title="Latest activity" description="Updates as people tap their cards." action={<Link to="/attendance" className="text-[13px] font-medium text-brand hover:underline">Today’s attendance</Link>} flush>
            <ul aria-live="polite" className="divide-y divide-line">
              {recent.data?.slice(0, 14).map((r) => (
                <li key={r.id} className="flex items-center gap-4 px-4 py-2.5">
                  <span className="w-12 font-medium tabular-nums">{clockTime(r.at)}</span>
                  <span className="min-w-0 flex-1"><span className="font-medium">{r.employee.name}</span> <span className="text-ink-soft">{PUNCH_LABEL[r.punch].toLowerCase()}</span><span className="block truncate text-[13px] text-muted">{r.method === 'CARD' ? r.device : `Recorded by ${r.by}: ${r.note}`}</span></span>
                  {r.simulated && <Simulated />}
                </li>
              ))}
            </ul>
            {recent.data?.length === 0 && <EmptyState title="Nothing yet" body="Taps show up here straight away." />}
          </Panel>
          <div className="space-y-5">
            {refused.length > 0 && <Panel title="Cards that didn’t work" flush><ul aria-live="polite" className="divide-y divide-line">{refused.map((t) => <li key={t.id} className="px-4 py-2.5"><span className="font-medium">{t.employee ?? 'Unknown card'}</span><span className="float-right text-[13px] text-muted">{clockTime(t.at)}</span><span className="block text-ink-soft">{t.kind === 'refused' && t.reason} <span className="text-muted">{t.device}</span></span></li>)}</ul></Panel>}
            <Panel title="This server">
              <DetailList className="xl:grid-cols-2" items={[['Korè Enterprise', o && <Badge tone={CLOUD[o.sync.state].tone}>{CLOUD[o.sync.state].label}</Badge>], ['Waiting to be sent', o && (o.sync.waiting ? plural(o.sync.waiting, 'event') : 'Nothing')], ['Last in step', o?.sync.lastSyncAt && ago(o.sync.lastSyncAt)], ['Device Bridge', o && (o.bridge.online ? <Badge tone="success">Running</Badge> : <Badge tone="danger">Not running</Badge>)], ['Processor', o && `${o.machine.cpuPercent}%`], ['Memory', o && `${o.machine.memoryPercent}%`], ['Storage used', o?.machine.diskPercent != null && `${o.machine.diskPercent}%`], ['Last backup', o?.lastBackupAt && ago(o.lastBackupAt)]]} />
            </Panel>
            <Panel title="Devices" action={<Link to="/devices" className="text-[13px] font-medium text-brand hover:underline">All devices</Link>} flush>
              <ul className="divide-y divide-line">{o?.devices.map((d) => <li key={d.key} className="flex items-center justify-between gap-3 px-4 py-2.5"><span className="flex items-center gap-2">{d.name} {d.simulated && <Simulated />}</span><DeviceStateBadge state={d.state} /></li>)}</ul>
              {o?.devices.length === 0 && <EmptyState title="No devices" />}
            </Panel>
          </div>
        </div>
      </div>
    </Page>
  );
}
