import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DEVICE_KINDS, showUid } from '@kore/contracts';
import { toast } from 'sonner';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { Input, NativeSelect } from '@kore/ui/components/ui/input';
import { api } from '@kore/ui/services/api';
import { dayTime } from '@kore/ui/utils/format';
import { useCan } from '@/app/session';
import { DeviceStateBadge, PURPOSES, Simulated } from '@/labels';
import { Table } from '@/table';
import type { Bridge, CardRow, Device } from '@/types';

/** Stands in for real hardware, so every step can be tried before any is bought. */
function TryOut({ devices }: { devices: Device[] }) {
  const can = useCan();
  const readers = devices.filter((d) => d.kind === 'READER');
  const [key, setKey] = useState(readers[0]?.key ?? '');
  const [uid, setUid] = useState('04A1B2C3D4E5F6');
  const [busy, setBusy] = useState(false);
  const cards = useQuery({ queryKey: ['cards'], queryFn: () => api.get<CardRow[]>('/cards'), enabled: can('local.cards') }).data?.filter((c) => c.state !== 'REVOKED' && c.employee);
  const send = async (path: string, body: object, done: string) => {
    setBusy(true);
    try {
      const r = await api.post<{ ok: boolean; detail: string | null }>(path, body);
      if (r.ok) toast.success(done);
      else toast.error(r.detail ?? 'It didn’t work.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={<span className="flex items-center gap-2">Try it out <Simulated /></span>} description="These devices are pretend. Use them to practise and test before connecting real ones." className="mt-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="mb-1.5 block text-[13px] font-medium">Reader</span><NativeSelect value={key} onChange={(e) => setKey(e.target.value)} className="w-64">{readers.map((d) => <option key={d.key} value={d.key}>{d.name} ({PURPOSES[d.purpose].toLowerCase()})</option>)}</NativeSelect></label>
        <label className="block"><span className="mb-1.5 block text-[13px] font-medium">Card number</span><Input value={uid} maxLength={29} onChange={(e) => setUid(e.target.value.toUpperCase().replace(/[^0-9A-F]/g, ''))} className="w-56 tabular-nums" /></label>
        {!!cards?.length && <label className="block"><span className="mb-1.5 block text-[13px] font-medium">Or someone’s card</span><NativeSelect value={cards.some((c) => c.uid === uid) ? uid : ''} onChange={(e) => e.target.value && setUid(e.target.value)} className="w-64"><option value="">Choose</option>{cards.map((c) => <option key={c.id} value={c.uid}>{c.employee!.name}, {showUid(c.uid)}</option>)}</NativeSelect></label>}
        <Button variant="primary" loading={busy} disabled={!key} onClick={() => void send(`/devices/${encodeURIComponent(key)}/simulate`, { action: 'card', uid, technology: 'NTAG215' }, 'Card held to the reader')}>Hold card to reader</Button>
        <Button disabled={busy} onClick={() => setUid(`04${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`)}>New card number</Button>
      </div>
      <ul className="mt-5 divide-y divide-line border-t border-line">
        {devices.map((d) => (
          <li key={d.key} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className="w-64">{d.name}</span><DeviceStateBadge state={d.state} />
            <span className="ml-auto flex gap-2">
              {d.state === 'OFFLINE' ? <Button size="sm" disabled={busy} onClick={() => void send(`/devices/${encodeURIComponent(d.key)}/simulate`, { action: 'state', state: 'READY' }, 'Plugged back in')}>Plug back in</Button> : <Button size="sm" disabled={busy} onClick={() => void send(`/devices/${encodeURIComponent(d.key)}/simulate`, { action: 'state', state: 'OFFLINE' }, 'Unplugged')}>Unplug</Button>}
              {d.state === 'ERROR' ? <Button size="sm" disabled={busy} onClick={() => void send(`/devices/${encodeURIComponent(d.key)}/simulate`, { action: 'state', state: 'READY' }, 'Fixed')}>Fix</Button> : <Button size="sm" disabled={busy} onClick={() => void send(`/devices/${encodeURIComponent(d.key)}/simulate`, { action: 'state', state: 'ERROR' }, 'Fault started')}>Make it fail</Button>}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function DevicesPage() {
  const can = useCan();
  const client = useQueryClient();
  const [pairing, setPairing] = useState(false);
  const { data, error, refetch } = useQuery({ queryKey: ['devices'], queryFn: () => api.get<{ bridge: Bridge; devices: Device[] }>('/devices') });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const manage = can('local.devices');
  const pretend = data?.devices.filter((d) => d.simulated) ?? [];
  const test = (d: Device) => toast.promise(api.post<{ ok: boolean; detail: string | null }>(`/devices/${encodeURIComponent(d.key)}/test`).then((r) => { if (!r.ok) throw new Error(r.detail ?? 'It didn’t answer.'); return r; }), { loading: `Testing ${d.name}…`, success: (r) => r.detail ?? `${d.name} answered`, error: (e: Error) => e.message });
  return (
    <Page title="Devices" description="Found by the Device Bridge, the program on this server that talks to card readers, printers and doors." meta={data && <Badge tone={data.bridge.online ? 'success' : 'danger'}>{data.bridge.online ? `Device Bridge running, version ${data.bridge.version}` : 'Device Bridge not running'}</Badge>} actions={manage && <Button onClick={() => setPairing(true)}>Allow a new Device Bridge</Button>}>
      <Table
        head={['Device', 'Type', 'Used for', 'Where', 'Status', 'Since', '']} rows={data?.devices} empty={<EmptyState title="No devices found" body={data?.bridge.online ? 'Plug one in and it appears here.' : 'Start the Device Bridge on this computer.'} />}
        row={(d) => (
          <tr key={d.key}>
            <td><span className="flex items-center gap-2 font-medium">{d.name} {d.simulated && <Simulated />}</span><span className="text-[13px] text-muted">{d.adapter}</span></td><td>{DEVICE_KINDS[d.kind]}</td>
            <td>{d.known && !d.enabled && d.purpose !== 'NONE' ? <span className="text-muted">Turned off</span> : d.purpose === 'NONE' ? <span className="text-warning">Not set up</span> : PURPOSES[d.purpose]}</td><td>{d.location ?? <span className="text-muted">Not set</span>}</td>
            <td><DeviceStateBadge state={d.state} />{d.detail && <span className="block text-[13px] text-muted">{d.detail}</span>}</td><td>{dayTime(d.changedAt)}</td><td className="text-right">{manage && <Button size="sm" onClick={() => test(d)}>Test</Button>}</td>
          </tr>
        )}
      />
      <p className="mt-3 text-[13px] text-muted">Choose what each device is used for in Korè Enterprise, under Office servers.</p>
      {manage && pretend.length > 0 && <TryOut devices={pretend} />}
      <ConfirmDialog open={pairing} onOpenChange={setPairing} title="Allow a new Device Bridge?" body="Only needed after reinstalling it. The one connected now is cut off, and the next one started on this computer takes its place." confirmLabel="Allow" success="Start the Device Bridge again to finish" onConfirm={() => api.post('/bridge/new-pairing').then(() => client.invalidateQueries({ queryKey: ['devices'] }))} />
    </Page>
  );
}
