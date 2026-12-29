import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, ShieldAlert } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import type { Column } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { PickerField, SelectField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel, Skeleton } from '@kore/ui/components/ui/display';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { code, optionalPick, requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { useUiStore } from '@kore/ui/stores/ui-store';
import { ago, dayTime } from '@kore/ui/utils/format';
import { Simulated } from '@/features/cards/card-panel';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { useCan } from '@/hooks/use-session';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { Outcome, whoAt } from './activity';
import { RuleList } from './rules';
import { type Door, DOOR_STATES, type DoorEvent, type DoorMode, MODES, NEEDS } from './types';

const schema = z.object({ name: requiredText(80), code, branch: requiredPick, location: optionalPick, controller: optionalPick, controllerDoor: z.string().regex(/^\d+$/, 'Enter a whole number.').refine((v) => Number(v) >= 1 && Number(v) <= 64, 'Enter 1 to 64.'), needs: z.enum(['BASIC', 'STRONG']) });

function DoorForm({ record: r, open, onClose, onSaved }: FormProps<Door>) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', branch: r?.branch ?? null, location: r?.location ?? null, controller: r?.controller ?? null, controllerDoor: String(r?.controllerDoor ?? 1), needs: r?.needs ?? 'BASIC' } });
  const c = form.control;
  const [branch, needs] = useWatch({ control: c, name: ['branch', 'needs'] });
  const controllers = { key: `controllers:${branch?.id}`, load: async (search: string) => (await api.get<{ id: string; name: string; simulated: boolean }[]>('/doors/controllers', { branchId: branch?.id })).filter((d) => d.name.toLowerCase().includes(search.toLowerCase())).map((d) => ({ id: d.id, name: d.name, detail: d.simulated ? 'Simulated' : undefined })) };
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit door' : 'Add door'} saveLabel={r ? 'Save changes' : 'Add door'} success={r ? 'Door saved' : 'Door added'} fieldNames={{ branchId: 'branch', locationId: 'location', controllerId: 'controller' }}
      onSave={async ({ branch: b, location, controller, controllerDoor, ...v }) => { const body = { ...v, branchId: b?.id, locationId: location?.id ?? null, controllerId: controller?.id ?? null, controllerDoor: Number(controllerDoor) }; await (r ? api.patch(`/doors/${r.id}`, body) : api.post('/doors', body)); onSaved(); }}
    >
      <TextField control={c} name="name" label="Door name" required />
      <TextField control={c} name="code" label="Code" hint="A short reference, such as LAG-SRV." required className="half" />
      <PickerField control={c} name="branch" label="Branch" source={recordSource('branches')} required className="half" />
      <PickerField control={c} name="location" label="Where it is" source={recordSource('locations', { branchId: branch?.id })} disabled={!branch} placeholder={branch ? 'Choose' : 'Choose a branch first'} noneLabel="Not set" />
      <PickerField control={c} name="controller" label="Door controller" hint="Found by the office server." source={controllers} disabled={!branch} placeholder={branch ? 'Choose' : 'Choose a branch first'} noneLabel="Not connected yet" className="half" />
      <TextField control={c} name="controllerDoor" label="Connection on the controller" hint="Which numbered door it is wired to." inputMode="numeric" required className="half" />
      <SelectField control={c} name="needs" label="Cards accepted" required placeholder="" options={[{ value: 'BASIC', label: NEEDS.BASIC }, { value: 'STRONG', label: NEEDS.STRONG }]} />
      {needs === 'BASIC'
        ? <p className="flex gap-2 rounded-md bg-warning-wash px-3 py-2.5 text-[13px] text-warning"><ShieldAlert className="size-4 shrink-0" /> The cards you have now (NTAG215) can be copied. Don’t rely on them for rooms with money, servers or private records.</p>
        : <p className="text-[13px] text-muted">The cards you have now (NTAG215) won’t open this door. It needs cards that can prove who they are, such as MIFARE DESFire.</p>}
    </FormDrawer>
  );
}

const CHANGES: Record<DoorMode, { label: string; title: string; body: string }> = {
  LOCKED: { label: 'Lock down', title: 'Lock this door down?', body: 'No card opens it until someone puts it back to normal. Make sure people can still get out.' },
  OPEN: { label: 'Open to everyone', title: 'Open this door to everyone?', body: 'It stays unlocked, with no card needed, until someone puts it back to normal.' },
  NORMAL: { label: 'Back to normal', title: 'Put this door back to normal?', body: 'Cards decide who gets in again.' },
};
interface Delivery { serverId: string; office: string; reached: boolean; doorsWaiting: string[]; lastSeenAt: string | null }

function DoorDetails({ id }: { id: string }) {
  const can = useCan();
  const client = useQueryClient();
  const [to, setTo] = useState<DoorMode | null>(null);
  const { data: d, error, refetch } = useQuery({ queryKey: ['doors', id], queryFn: () => api.get<Door & { offices: Delivery[] }>(`/doors/${id}`), refetchInterval: 5_000 });
  const events = useQuery({ queryKey: ['doors', 'events', { doorId: id }], queryFn: () => api.get<PageOf<DoorEvent>>('/doors/events', { doorId: id, pageSize: 10 }), refetchInterval: 10_000 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!d) return <Skeleton className="h-64" />;
  const office = d.offices[0];
  const waiting = !!office && (!office.reached || office.doorsWaiting.length > 0);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={MODES[d.mode].tone}>{MODES[d.mode].label}</Badge>
        {can('doors.control') && d.status === 'ACTIVE' && <span className="ml-auto flex gap-2">{(['LOCKED', 'OPEN', 'NORMAL'] as const).filter((m) => m !== d.mode && (d.mode === 'NORMAL' || m === 'NORMAL')).map((m) => <Button key={m} size="sm" className={m === 'LOCKED' ? 'text-danger' : undefined} onClick={() => setTo(m)}>{CHANGES[m].label}</Button>)}</span>}
      </div>
      {d.mode !== 'NORMAL' && <p className="text-ink-soft">{d.modeReason}. Set by {d.modeBy}, {d.modeAt && dayTime(d.modeAt)}.</p>}
      <DetailList className="xl:grid-cols-2" items={[
        ['Branch', d.branch.name], ['Where it is', d.location?.name], ['Cards accepted', NEEDS[d.needs]], ['Zones', d.zones.map((z) => z.name).join(', ')],
        ['Last reported', d.state && <span key="s">{DOOR_STATES[d.state]?.label ?? d.state}{d.stateAt && `, ${ago(d.stateAt)}`}</span>],
        ['Door controller', d.controller && <span key="c" className="inline-flex flex-wrap items-center gap-2">{d.controller.name}, connection {d.controllerDoor} {d.controller.simulated && <Simulated />}</span>],
      ]} />
      <div className="flex items-start gap-2.5 rounded-md border border-line px-3 py-2.5">
        {!d.controller || waiting || !office ? <Clock className="mt-0.5 size-4 shrink-0 text-warning" /> : <Check className="mt-0.5 size-4 shrink-0 text-success" />}
        <span>{!d.controller ? 'Not connected to a door controller, so this door isn’t controlled yet.' : !office ? 'Waiting for the office server.' : !office.reached ? `Waiting for ${office.office} to pick up the latest change${office.lastSeenAt ? `. Last connected ${ago(office.lastSeenAt)}` : ''}.` : waiting ? `The office has the latest change, but the door doesn’t yet.${d.controller.listDetail ? ` ${d.controller.listDetail}` : ''}` : 'The door has the latest changes.'}</span>
      </div>
      <Panel title="Who can enter" flush><RuleList filter={{ doorId: id }} show="who" /></Panel>
      <Panel title="Latest activity" flush>
        <ul className="divide-y divide-line">
          {events.data?.data.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-x-3 px-4 py-2.5"><span className="w-36 text-[13px] text-muted">{dayTime(e.at)}</span><span className="flex-1">{whoAt(e)}</span><Outcome event={e} /></li>)}
          {events.data?.data.length === 0 && <li className="px-4 py-6 text-center text-muted">Nothing yet</li>}
        </ul>
      </Panel>
      {to && <ConfirmDialog open onOpenChange={() => setTo(null)} danger={to !== 'NORMAL'} title={CHANGES[to].title} body={CHANGES[to].body} confirmLabel={CHANGES[to].label} reasonLabel="Reason" success="Sent to the office" onConfirm={(reason) => api.post(`/doors/${id}/mode`, { mode: to, reason }).then(() => client.invalidateQueries({ queryKey: ['doors'] }))} />}
    </div>
  );
}

const COLUMNS: Column<Door>[] = [
  { id: 'name', header: 'Door', sort: 'name', cell: (d) => <span className="font-medium">{d.name}</span> },
  { id: 'code', header: 'Code', sort: 'code', cell: (d) => d.code },
  { id: 'branch', header: 'Branch', sort: 'branch', cell: (d) => d.branch.name },
  { id: 'location', header: 'Where', cell: (d) => d.location?.name },
  { id: 'needs', header: 'Cards accepted', cell: (d) => NEEDS[d.needs] },
  { id: 'controller', header: 'Controller', cell: (d) => (d.controller ? <span className="flex items-center gap-2">{d.controller.name} {d.controller.simulated && <Simulated />}</span> : <span className="text-warning">Not connected</span>) },
  { id: 'mode', header: 'Now', cell: (d) => <Badge tone={MODES[d.mode].tone}>{MODES[d.mode].label}</Badge> },
];

export function DoorsPage() {
  const branch = useUiStore((s) => s.branch);
  const { values, set } = useListState('name:asc');
  return (
    <>
      <RecordList<Door> resource="doors" title="Doors" description="Each door’s controller decides by itself who gets in, even when the internet is down." noun={['door', 'doors']} columns={COLUMNS} nameOf={(d) => d.name} defaultSort="name:asc" managePermission="doors.manage" Form={DoorForm} scope={branch ? { branchId: branch.id } : undefined} emptyBody="Add a door, connect it to a door controller, then choose who can enter." noExport onOpen={(d) => set({ door: d.id, page: values.page })} />
      <Drawer open={!!values.door} onOpenChange={() => set({ door: null, page: values.page })} title="Door">{values.door && <DoorDetails id={values.door} />}</Drawer>
    </>
  );
}
