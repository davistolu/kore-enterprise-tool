import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEVICE_KINDS, DEVICE_STATES, OFFICE_COMMANDS, type OfficeCommandName } from '@kore/contracts';
import { ChevronDown, Ellipsis } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { PickerField, SelectField, SwitchField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel, Skeleton, Tab, TabList, TabPanel, Tabs, type Tone } from '@kore/ui/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@kore/ui/components/ui/menu';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { optionalPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ago, dayTime, plural } from '@kore/ui/utils/format';
import { Activity } from '@/features/audit-log/activity';
import { useCan } from '@/hooks/use-session';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { OfficeState } from './offices-page';
import { useNewCode, type PairingCode } from './pairing';
import { type Command, type Device, FITS, type LogLine, type Office, type Problem, PURPOSES } from './types';

const STATE_TONE: Record<Device['state'], Tone> = { READY: 'success', BUSY: 'info', OFFLINE: 'neutral', ERROR: 'danger' };
const COMMAND_STATUS: Record<Command['status'], { label: string; tone: Tone }> = { QUEUED: { label: 'Waiting', tone: 'warning' }, DONE: { label: 'Done', tone: 'success' }, FAILED: { label: 'Didn’t work', tone: 'danger' }, EXPIRED: { label: 'Not delivered', tone: 'neutral' } };
const EVENT_NAMES: Record<string, string> = { 'card.registered': 'A card was given out', 'card.blocked': 'A card was blocked', 'attendance.recorded': 'Attendance', 'access.decided': 'A door was used', 'print.changed': 'A card was printed' };

function Meter({ label, value }: { label: string; value: number | null | undefined }) {
  const high = (value ?? 0) >= 90;
  return (
    <div>
      <div className="flex justify-between"><span className="text-[13px] text-muted">{label}</span><span className={high ? 'font-medium text-danger' : 'font-medium'}>{value === null || value === undefined ? 'Unknown' : `${value}%`}</span></div>
      <div role="meter" aria-label={label} aria-valuenow={value ?? 0} aria-valuemin={0} aria-valuemax={100} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/8"><div className={high ? 'h-full bg-danger' : 'h-full bg-brand'} style={{ width: `${value ?? 0}%` }} /></div>
    </div>
  );
}

function DeviceForm({ office, device: d, onClose, onSaved }: { office: Office; device: Device; onClose: () => void; onSaved: () => void }) {
  const form = useForm({ resolver: zodResolver(z.object({ name: requiredText(80), purpose: z.enum(Object.keys(PURPOSES) as [keyof typeof PURPOSES]), location: optionalPick, enabled: z.boolean() })), defaultValues: { name: d.name, purpose: d.purpose, location: d.location, enabled: d.enabled } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Set up device" description={`${DEVICE_KINDS[d.kind]}, ${d.adapter}`} saveLabel="Save changes" success="Device saved" fieldNames={{ locationId: 'location' }} onSave={async ({ location, ...v }) => { await api.patch(`/offices/${office.id}/devices/${d.id}`, { ...v, locationId: location?.id ?? null }); onSaved(); }}>
      <TextField control={form.control} name="name" label="Name" hint="Shown in attendance records." required />
      <SelectField control={form.control} name="purpose" label="Used for" required options={FITS[d.kind].map((value) => ({ value, label: PURPOSES[value] }))} />
      <PickerField control={form.control} name="location" label="Where it is" source={recordSource('locations', { branchId: office.branch.id })} noneLabel="Not set" />
      <SwitchField control={form.control} name="enabled" label="Turned on" hint="When off, anything held to it is ignored." />
    </FormDrawer>
  );
}

function Devices({ office }: { office: Office }) {
  const can = useCan();
  const client = useQueryClient();
  const [editing, setEditing] = useState<Device | null>(null);
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['offices', office.id, 'devices'], queryFn: () => api.get<Device[]>(`/offices/${office.id}/devices`), refetchInterval: 15_000 });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isPending) return <Skeleton className="h-40" />;
  if (!data.length) return <EmptyState title="No devices yet" body="They show up here by themselves once the Device Bridge is running on the office computer." />;
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full">
        <thead><tr className="border-b border-line bg-sunken text-left text-[13px] text-muted">{['Device', 'Type', 'Used for', 'Where', 'Status', ''].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr></thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.id} className="border-b border-line last:border-0">
              <td className="px-4 py-2.5"><span className="flex items-center gap-2 font-medium">{d.name} {d.simulated && <Badge tone="info">Simulated</Badge>}</span><span className="text-[13px] text-muted">{d.adapter}</span></td>
              <td className="px-4">{DEVICE_KINDS[d.kind]}</td><td className="px-4">{d.enabled ? d.purpose === 'NONE' ? <span className="text-warning">Not set up</span> : PURPOSES[d.purpose] : <span className="text-muted">Turned off</span>}</td><td className="px-4">{d.location?.name ?? <span className="text-muted">Not set</span>}</td>
              <td className="px-4"><Badge tone={STATE_TONE[d.state]}>{DEVICE_STATES[d.state]}</Badge><span className="block text-[13px] text-muted">{d.detail ?? `Since ${dayTime(d.stateAt)}`}</span></td>
              <td className="px-4 text-right">{can('offices.manage') && <Button size="sm" onClick={() => setEditing(d)}>Set up</Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && <DeviceForm office={office} device={editing} onClose={() => setEditing(null)} onSaved={() => void client.invalidateQueries({ queryKey: ['offices', office.id] })} />}
    </div>
  );
}

function Clashes({ office }: { office: Office }) {
  const client = useQueryClient();
  const [open, setOpen] = useState<{ p: Problem; decision: 'APPLY' | 'IGNORE' } | null>(null);
  const list = useListState('');
  const all = { status: list.values.status, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['offices', office.id, 'problems', all], queryFn: () => api.get<PageOf<Problem>>(`/offices/${office.id}/problems`, all), placeholderData: keepPreviousData });
  const columns: Column<Problem>[] = [
    { id: 'what', header: 'What happened', cell: (p) => <span className="font-medium">{EVENT_NAMES[p.kind] ?? p.kind}</span> },
    { id: 'problem', header: 'Why it clashes', cell: (p) => p.problem, className: 'max-w-lg' },
    { id: 'when', header: 'When', cell: (p) => dayTime(p.occurredAt) },
    { id: 'result', header: 'Decision', cell: (p) => (p.status === 'RESOLVED' ? <span>{p.resolution}<span className="block text-[13px] text-muted">{p.resolvedBy}</span></span> : <Badge tone="warning">Needs a decision</Badge>) },
  ];
  return (
    <>
      <DataTable
        name="clashes" columns={columns} query={query} list={list} noun={['clash', 'clashes']} filterKeys={['status']} filters={<FilterSelect label="Status" value={list.values.status} onChange={(v) => list.set({ status: v })} options={[{ value: 'PROBLEM', label: 'Needs a decision' }, { value: 'RESOLVED', label: 'Settled' }]} />}
        rowActions={(p) => p.status === 'PROBLEM' && <span className="flex justify-end gap-1.5"><Button size="sm" onClick={() => setOpen({ p, decision: 'IGNORE' })}>Ignore</Button><Button size="sm" variant="primary" onClick={() => setOpen({ p, decision: 'APPLY' })}>Accept</Button></span>}
        empty={{ title: 'No clashes', body: 'When something recorded at the office disagrees with what is here, it waits for a decision instead of overwriting anything.' }}
      />
      {open && <ConfirmDialog open onOpenChange={() => setOpen(null)} title={open.decision === 'APPLY' ? 'Accept what the office recorded?' : 'Ignore what the office recorded?'} body={<>{open.p.problem} {open.decision === 'APPLY' ? 'Accepting replaces what is here.' : 'What is here stays as it is. The office record is kept for reference.'}</>} reasonLabel="Reason" confirmLabel={open.decision === 'APPLY' ? 'Accept' : 'Ignore'} success="Settled" onConfirm={(reason) => api.post(`/offices/${office.id}/problems/${open.p.id}`, { decision: open.decision, reason }).then(() => client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' }))} />}
    </>
  );
}

const LEVELS: Record<LogLine['data']['level'], { label: string; tone: Tone }> = { INFO: { label: 'Note', tone: 'neutral' }, WARNING: { label: 'Warning', tone: 'warning' }, ERROR: { label: 'Problem', tone: 'danger' } };

function Logs({ office }: { office: Office }) {
  const list = useListState('');
  const all = { search: list.search, level: list.values.level, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['offices', office.id, 'logs', all], queryFn: () => api.get<PageOf<LogLine>>(`/offices/${office.id}/logs`, all), placeholderData: keepPreviousData });
  const columns: Column<LogLine>[] = [
    { id: 'when', header: 'When', cell: (l) => <span className="whitespace-nowrap">{dayTime(l.occurredAt)}</span> },
    { id: 'level', header: 'Level', cell: (l) => <Badge tone={LEVELS[l.data.level].tone}>{LEVELS[l.data.level].label}</Badge> },
    { id: 'area', header: 'Area', cell: (l) => l.data.area },
    { id: 'message', header: 'What happened', cell: (l) => l.data.message },
    { id: 'by', header: 'Who', cell: (l) => l.data.by?.name ?? <span className="text-muted">The server</span> },
  ];
  return <DataTable name="office-logs" columns={columns} query={query} list={list} noun={['entry', 'entries']} searchPlaceholder="Search the log" filterKeys={['level']} filters={<FilterSelect label="Level" value={list.values.level} onChange={(v) => list.set({ level: v })} options={Object.entries(LEVELS).map(([value, l]) => ({ value, label: l.label }))} />} empty={{ title: 'Nothing in the log yet' }} />;
}

export function OfficePage() {
  const { id = '' } = useParams();
  const can = useCan();
  const client = useQueryClient();
  const code = useNewCode();
  const [ask, setAsk] = useState<'code' | 'revoke' | null>(null);
  const { data: o, isPending, error, refetch } = useQuery({ queryKey: ['offices', id], queryFn: () => api.get<Office>(`/offices/${id}`), refetchInterval: 10_000 });
  const commands = useQuery({ queryKey: ['offices', id, 'commands'], queryFn: () => api.get<Command[]>(`/offices/${id}/commands`) });
  if (isPending) return <div className="space-y-4 p-8"><Skeleton className="h-8 w-64" /><Skeleton className="h-60 rounded-lg" /></div>;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const refresh = () => client.invalidateQueries({ queryKey: ['offices'] });
  const send = (name: OfficeCommandName) => {
    const work = api.post<Command>(`/offices/${id}/commands`, { name }).then((c) => {
      void refresh();
      if (c.status === 'FAILED') throw new Error(c.detail ?? 'It didn’t work.');
      return c;
    });
    toast.promise(work, { loading: `${OFFICE_COMMANDS[name].label}…`, success: (c) => (c.status === 'QUEUED' ? 'The office is offline. It will be asked if it reconnects within 15 minutes.' : (c.detail ?? 'Done')), error: (e: Error) => e.message });
  };
  const h = o.health;
  const live = o.status !== 'REVOKED';
  return (
    <Page
      title={o.name} description={o.branch.name} meta={<OfficeState office={o} />}
      actions={live && (
        <>
          {can('offices.command') && o.status === 'ACTIVE' && (
            <Menu><MenuTrigger asChild><Button>Maintenance <ChevronDown /></Button></MenuTrigger><MenuContent>{(Object.keys(OFFICE_COMMANDS) as OfficeCommandName[]).map((k) => <MenuItem key={k} onSelect={() => send(k)}>{OFFICE_COMMANDS[k].label}</MenuItem>)}</MenuContent></Menu>
          )}
          {can('offices.manage') && <Menu><MenuTrigger asChild><Button size="icon" aria-label="More actions" icon={<Ellipsis />} /></MenuTrigger><MenuContent><MenuItem onSelect={() => setAsk('code')}>{o.status === 'WAITING' ? 'Get a new pairing code' : 'Move to another computer'}</MenuItem><MenuItem danger onSelect={() => setAsk('revoke')}>Remove this server</MenuItem></MenuContent></Menu>}
        </>
      )}
    >
      {o.status === 'ACTIVE' && !o.online && <p className="mb-5 rounded-md bg-warning-wash px-4 py-3 text-warning">This office can’t be reached{o.lastSeenAt && `, last heard from ${ago(o.lastSeenAt)}`}. Attendance and cards carry on there and arrive here when it reconnects. {o.changesWaiting > 0 && `${plural(o.changesWaiting, 'change')} made here, including any cancelled cards, ${o.changesWaiting === 1 ? 'hasn’t' : 'haven’t'} reached it yet.`}</p>}
      {o.online && o.alerts.length > 0 && <ul className="mb-5 rounded-md bg-warning-wash px-4 py-3 text-warning">{o.alerts.map((a) => <li key={a.key}>{o.name} {a.text}, since {dayTime(a.since)}.</li>)}</ul>}
      {o.status === 'WAITING' && <EmptyState title="Waiting for the office computer" body={o.pairingExpiresAt && Date.parse(o.pairingExpiresAt) > Date.now() ? 'Type the pairing code on the office computer to connect it.' : 'The pairing code has run out. Get a new one.'} action={can('offices.manage') && <Button onClick={() => setAsk('code')}>Get a new pairing code</Button>} />}
      {o.status !== 'WAITING' && (
        <Tabs defaultValue="overview">
          <TabList><Tab value="overview">Overview</Tab><Tab value="devices">Devices</Tab>{can('offices.review') && <Tab value="clashes">Clashes{o.problems > 0 && <Badge tone="warning" className="ml-1.5">{o.problems}</Badge>}</Tab>}<Tab value="logs">Log</Tab>{can('audit.view') && <Tab value="activity">Changes</Tab>}</TabList>
          <TabPanel value="overview" className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
            <div className="space-y-5">
              <Panel title="Connection">
                <DetailList items={[['Last heard from', o.lastSeenAt && ago(o.lastSeenAt)], ['Has all changes from here', o.upToDate ? 'Yes' : `No, ${plural(o.changesWaiting, 'change')} waiting`], ['Last confirmed', dayTime(o.appliedAt)], ['Waiting to be sent from the office', h ? (h.waiting ? `${plural(h.waiting, 'event')}, oldest ${ago(h.oldestWaitingAt!)}` : 'Nothing') : null], ['Last event received', o.lastEventAt ? ago(o.lastEventAt) : 'None yet'], ['Device Bridge', h ? (h.bridgeOnline ? `Running, version ${h.bridgeVersion}` : <span className="text-danger">Not running</span>) : null]]} />
              </Panel>
              <Panel title="Recent requests" flush>
                {commands.data?.length ? <ul className="divide-y divide-line">{commands.data.slice(0, 8).map((c) => <li key={c.id} className="flex items-start justify-between gap-4 px-4 py-2.5"><span>{OFFICE_COMMANDS[c.name]?.label ?? c.name}<span className="block text-[13px] text-muted">{c.requestedBy}, {ago(c.createdAt)}{c.detail && `. ${c.detail}`}</span></span><Badge tone={COMMAND_STATUS[c.status].tone}>{COMMAND_STATUS[c.status].label}</Badge></li>)}</ul> : <EmptyState title="No requests yet" body="Maintenance requests sent to this office show here." />}
              </Panel>
            </div>
            <Panel title="Computer">
              {h ? <div className="space-y-4"><Meter label="Processor" value={h.cpuPercent} /><Meter label="Memory" value={h.memoryPercent} /><Meter label="Storage used" value={h.diskPercent} /></div> : <p className="text-muted">No report yet.</p>}
              <DetailList className="mt-5 border-t border-line pt-4 xl:grid-cols-2" items={[['Computer name', o.hostName], ['Software version', o.version], ['Running since', dayTime(h?.startedAt)], ['Connected on', dayTime(o.pairedAt)], ['Security key changed', dayTime(o.keyChangedAt) || 'Never']]} />
            </Panel>
          </TabPanel>
          <TabPanel value="devices"><Devices office={o} /></TabPanel>
          <TabPanel value="clashes"><Clashes office={o} /></TabPanel>
          <TabPanel value="logs"><Logs office={o} /></TabPanel>
          <TabPanel value="activity"><Panel title="Changes to this server" flush><Activity targetId={o.id} /></Panel></TabPanel>
        </Tabs>
      )}
      <ConfirmDialog open={ask === 'code'} onOpenChange={() => setAsk(null)} title={o.status === 'ACTIVE' ? 'Connect a different computer?' : 'Get a new pairing code?'} body={o.status === 'ACTIVE' ? 'The computer connected now is cut off straight away and stops sending attendance.' : 'Any earlier code stops working.'} danger={o.status === 'ACTIVE'} confirmLabel="Get a code" onConfirm={async () => { code.setPairing(await api.post<PairingCode>(`/offices/${id}/pairing-code`)); await refresh(); }} />
      <ConfirmDialog open={ask === 'revoke'} onOpenChange={() => setAsk(null)} danger title={`Remove ${o.name}?`} body="It is cut off straight away and can’t reconnect. Everything it already sent is kept. If the computer was stolen, also cancel any cards you are worried about." reasonLabel="Reason" confirmLabel="Remove server" success="Office server removed" onConfirm={(reason) => api.post(`/offices/${id}/revoke`, { reason }).then(refresh)} />
      {code.dialog}
    </Page>
  );
}
