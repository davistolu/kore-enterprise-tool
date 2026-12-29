import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type CardTechnology, CARD_TECHNOLOGIES, REFUSALS } from '@kore/contracts';
import { toast } from 'sonner';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel, type Tone } from '@kore/ui/components/ui/display';
import { NativeSelect } from '@kore/ui/components/ui/input';
import { api } from '@kore/ui/services/api';
import { ago, clockTime, dayTime } from '@kore/ui/utils/format';
import { useCan } from '@/app/session';
import { DeviceStateBadge, DOOR_MODE, DOOR_STATE, Simulated } from '@/labels';
import { Table } from '@/table';
import type { CardRow, Door, DoorEvent } from '@/types';

type Ask = { kind: 'release'; door: Door } | { kind: 'mode'; doors: Door[] | null; mode: Door['mode'] };
const MODE_ASK: Record<Door['mode'], { button: string; title: (n: string) => string; body: string }> = {
  LOCKED: { button: 'Lock down', title: (n) => `Lock down ${n}?`, body: 'No card opens it until someone puts it back to normal. Make sure people can still get out.' },
  OPEN: { button: 'Open to everyone', title: (n) => `Open ${n} to everyone?`, body: 'It stays unlocked, with no card needed, until someone puts it back to normal.' },
  NORMAL: { button: 'Back to normal', title: (n) => `Put ${n} back to normal?`, body: 'Cards decide who gets in again.' },
};

function DoorEvents() {
  const { data, error, refetch } = useQuery({ queryKey: ['doors', 'events'], queryFn: () => api.get<DoorEvent[]>('/doors/events') });
  const tone = (e: DoorEvent): Tone => (e.kind === 'tried' ? (e.granted ? 'success' : 'danger') : (DOOR_STATE[e.state]?.tone ?? 'neutral'));
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return (
    <Panel title="Latest activity" description="The last 100 entries. Older ones are in Korè Enterprise." className="mt-5" flush>
      <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">
        {data?.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
            <time dateTime={e.at} title={dayTime(e.at)} className="w-14 font-medium tabular-nums">{clockTime(e.at)}</time>
            <span className="w-52">{e.door}</span>
            <Badge tone={tone(e)}>{e.kind === 'tried' ? (e.granted ? (e.by ? 'Opened by hand' : 'Let in') : 'Refused') : (DOOR_STATE[e.state]?.label ?? e.state)}</Badge>
            <span>{e.kind === 'tried' ? (e.by ?? e.person ?? 'Unknown card') : e.by}{e.kind === 'tried' && e.reason && <span className="text-muted">, {REFUSALS[e.reason].toLowerCase()}</span>}{e.kind === 'door' && e.note && <span className="text-muted">: {e.note}</span>}</span>
            {e.simulated && <span className="ml-auto"><Simulated /></span>}
          </li>
        ))}
      </ul>
      {data?.length === 0 && <EmptyState title="Nothing yet" body="It shows up here as people use the doors." />}
    </Panel>
  );
}

function TryOut({ doors }: { doors: Door[] }) {
  const can = useCan();
  const cards = useQuery({ queryKey: ['cards'], queryFn: () => api.get<CardRow[]>('/cards'), enabled: can('local.cards') }).data?.filter((c) => c.employee) ?? [];
  const [doorId, setDoor] = useState(doors[0].id);
  const [uid, setUid] = useState('');
  const [technology, setTechnology] = useState<CardTechnology>('NTAG215');
  const door = doors.find((d) => d.id === doorId) ?? doors[0];
  const send = async (body: object) => {
    try {
      const r = await api.post<{ ok: boolean; detail: string | null }>(`/devices/${encodeURIComponent(door.controller!.key)}/simulate`, { doorId: door.id, ...body });
      if (!r.ok) toast.error(r.detail ?? 'It didn’t work.');
      else if (r.detail) toast(r.detail);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <Panel title={<span className="flex items-center gap-2">Try it out <Simulated /></span>} description="These doors are pretend. The pretend controller decides by the same rules a real one is given." className="mt-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="mb-1.5 block text-[13px] font-medium">Door</span><NativeSelect value={door.id} onChange={(e) => setDoor(e.target.value)} className="w-56">{doors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</NativeSelect></label>
        <label className="block"><span className="mb-1.5 block text-[13px] font-medium">Card</span><NativeSelect value={uid} onChange={(e) => setUid(e.target.value)} className="w-56"><option value="">Someone unknown</option>{cards.map((c) => <option key={c.id} value={c.uid}>{c.employee!.name}</option>)}</NativeSelect></label>
        <label className="block"><span className="mb-1.5 block text-[13px] font-medium">Type of card</span><NativeSelect value={technology} onChange={(e) => setTechnology(e.target.value as CardTechnology)} className="w-52">{Object.entries(CARD_TECHNOLOGIES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</NativeSelect></label>
        <Button variant="primary" onClick={() => void send({ action: 'card', uid: uid || '04DEADBEEF0001', technology })}>Hold card to door</Button>
        <Button onClick={() => void send({ action: 'door', state: 'FORCED' })}>Force it open</Button>
        <Button onClick={() => void send({ action: 'door', state: 'HELD_OPEN' })}>Hold it open</Button>
      </div>
    </Panel>
  );
}

export function DoorsPage() {
  const can = useCan();
  const client = useQueryClient();
  const [ask, setAsk] = useState<Ask | null>(null);
  const { data, error, refetch } = useQuery({ queryKey: ['doors', 'list'], queryFn: () => api.get<Door[]>('/doors') });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const control = can('local.access');
  const pretend = data?.filter((d) => d.controller?.simulated) ?? [];
  const locked = data?.some((d) => d.mode !== 'NORMAL');
  const refresh = () => client.invalidateQueries({ queryKey: ['doors'] });
  const setMode = async (doors: Door[] | null, mode: Door['mode'], reason: string) => {
    const r = await api.post<{ ok: boolean; detail: string | null }>('/doors/mode', { doorIds: doors?.map((d) => d.id) ?? null, mode, reason });
    void refresh();
    if (r.ok) toast.success(mode === 'NORMAL' ? 'Back to normal' : mode === 'LOCKED' ? 'Locked down' : 'Opened to everyone');
    else toast.error(`Recorded, but not every door has it yet. ${r.detail ?? ''}`, { duration: 15_000 });
  };
  return (
    <Page title="Doors" description="Each door’s controller decides by itself, even when this server or the internet is off." actions={control && !!data?.length && <>
      {locked && <Button onClick={() => setAsk({ kind: 'mode', doors: null, mode: 'NORMAL' })}>All back to normal</Button>}
      <Button onClick={() => setAsk({ kind: 'mode', doors: null, mode: 'OPEN' })}>Open all doors</Button>
      <Button className="text-danger" onClick={() => setAsk({ kind: 'mode', doors: null, mode: 'LOCKED' })}>Lock down all doors</Button>
    </>}>
      <Table
        head={['Door', 'Now', 'Last reported', 'Controller', 'Access list', '']} rows={data} empty={<EmptyState title="No doors at this office" body="Add them in Korè Enterprise, under Doors." />}
        row={(d) => (
          <tr key={d.id}>
            <td><span className="font-medium">{d.name}</span><span className="block text-[13px] text-muted">{[d.location, d.needs === 'STRONG' && 'Secure cards only'].filter(Boolean).join(' · ')}</span></td>
            <td><Badge tone={DOOR_MODE[d.mode].tone}>{DOOR_MODE[d.mode].label}</Badge>{d.mode !== 'NORMAL' && d.modeReason && <span className="block text-[13px] text-muted">{d.modeReason}</span>}{!d.confirmed && <span className="block text-[13px] text-warning">Korè Enterprise not told yet</span>}</td>
            <td>{d.last ? <span>{DOOR_STATE[d.last.state]?.label ?? d.last.state} <span className="text-muted">{ago(d.last.at)}</span></span> : <span className="text-muted">Nothing yet</span>}</td>
            <td>{d.controller ? <span className="flex flex-wrap items-center gap-2">{d.controller.name} {d.controller.simulated && <Simulated />} <DeviceStateBadge state={d.controller.state} /></span> : <span className="text-warning">Not connected</span>}</td>
            <td>{!d.controller ? <span className="text-muted">None</span> : !d.controller.list ? <span className="text-muted">Not sent yet</span> : d.controller.list.ok ? <span>Up to date<span className="block text-[13px] text-muted">Changed {ago(d.controller.list.at)}</span></span> : <span className="text-danger">Not up to date<span className="block text-[13px]">{d.controller.list.detail}</span></span>}</td>
            <td className="text-right">{control && <span className="flex justify-end gap-2">
              {d.mode !== 'LOCKED' && d.controller && <Button size="sm" onClick={() => setAsk({ kind: 'release', door: d })}>Open once</Button>}
              {d.mode === 'NORMAL' ? <Button size="sm" className="text-danger" onClick={() => setAsk({ kind: 'mode', doors: [d], mode: 'LOCKED' })}>Lock down</Button> : <Button size="sm" onClick={() => setAsk({ kind: 'mode', doors: [d], mode: 'NORMAL' })}>Back to normal</Button>}
            </span>}</td>
          </tr>
        )}
      />
      {can('local.devices') && pretend.length > 0 && <TryOut doors={pretend} />}
      {data && data.length > 0 && <DoorEvents />}
      {ask?.kind === 'release' && <ConfirmDialog open onOpenChange={() => setAsk(null)} title={`Open ${ask.door.name} once?`} body="It unlocks for five seconds. Your name and the reason are recorded." reasonLabel="Reason" confirmLabel="Open door" success="The door was opened" onConfirm={(reason) => api.post(`/doors/${ask.door.id}/release`, { reason }).then(refresh)} />}
      {ask?.kind === 'mode' && <ConfirmDialog open onOpenChange={() => setAsk(null)} danger={ask.mode !== 'NORMAL'} title={MODE_ASK[ask.mode].title(ask.doors ? ask.doors[0].name : 'every door')} body={`${MODE_ASK[ask.mode].body} This works without the internet.`} reasonLabel="Reason" confirmLabel={MODE_ASK[ask.mode].button} onConfirm={(reason) => setMode(ask.doors, ask.mode, reason ?? '')} />}
    </Page>
  );
}
