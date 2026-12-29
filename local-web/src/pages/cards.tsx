import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BASIC_CARD_WARNING, CARD_TECHNOLOGIES, type CardTechnology, showUid } from '@kore/contracts';
import { ShieldAlert } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { CardScan, type ScannedCard, type ScanReader } from '@kore/ui/components/shared/card-scan';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { type Option, Picker } from '@kore/ui/components/ui/picker';
import { api, ApiError } from '@kore/ui/services/api';
import { CARD_STATE } from '@/labels';
import { Search, Table } from '@/table';
import type { CardRow, Employee, OnReader } from '@/types';

const people = { key: 'people-for-cards', load: async (search: string) => (await api.get<Employee[]>('/employees', { search })).filter((e) => e.status === 'ACTIVE').map((e) => ({ id: e.id, name: e.name, detail: `${e.staffNumber}${e.card?.state === 'ACTIVE' ? ', has a card' : ''}` })) };

/** Choose a person, scan a card, save. */
function GiveCard({ onSaved }: { onSaved: () => void }) {
  const [params, setParams] = useSearchParams();
  const [person, setPerson] = useState<Option | null>(params.get('person') ? { id: params.get('person')!, name: params.get('name') ?? '' } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [scanned, setScanned] = useState<ScannedCard | null>(null);
  const { data: readers } = useQuery({ queryKey: ['devices', 'readers'], queryFn: () => api.get<ScanReader[]>('/cards/readers') });
  // A reader kept for registering cards works without starting a scan, so either way counts.
  const { data: held } = useQuery({ queryKey: ['on-reader'], queryFn: () => api.get<OnReader | null>('/cards/on-reader'), refetchInterval: 20_000 });
  const read = scanned ?? held ?? null;
  const usable = read && read.technology && !read.holder;
  const save = async (replace: boolean) => {
    if (!person || !read) return;
    await api.post('/cards', { employeeId: person.id, readId: read.readId, replace });
    toast.success(`Card given to ${person.name}`);
    setPerson(null);
    setScanned(null);
    setParams({}, { replace: true });
    onSaved();
  };
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await save(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'has_card') setReplacing(true);
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="Give someone a card">
      <div className="grid items-start gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="person" className="mb-1.5 block text-[13px] font-medium">1. Choose the person</label>
          <Picker id="person" value={person} onChange={(p) => { setPerson(p); setError(''); }} source={people} placeholder="Choose a person" />
          <Button variant="primary" className="mt-4" disabled={!person || !usable} loading={busy} onClick={() => void submit()}>Give this card{person && ` to ${person.name}`}</Button>
          {error && <p role="alert" className="mt-3 rounded-md bg-danger-wash px-3 py-2 text-danger">{error}</p>}
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium">2. Scan the card</p>
          <CardScan readers={readers} read={read} onRead={setScanned} showUid={showUid} typeName={(t) => CARD_TECHNOLOGIES[t as CardTechnology].label} emptyText="No card reader is connected. Plug one into this server and check that the Device Bridge is running." scan={(reader, signal) => api.post<ScannedCard>('/cards/scan', { reader }, signal)} />
        </div>
      </div>
      <p className="mt-4 flex gap-2 text-[13px] text-warning"><ShieldAlert className="size-4 shrink-0" /> NTAG215: {BASIC_CARD_WARNING}</p>
      <ConfirmDialog open={replacing} onOpenChange={setReplacing} title={`Replace ${person?.name}’s card?`} body="Their old card stops working at once." confirmLabel="Replace card" onConfirm={() => save(true)} />
    </Panel>
  );
}

export function CardsPage() {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [blocking, setBlocking] = useState<CardRow | null>(null);
  const { data, error, refetch } = useQuery({ queryKey: ['cards'], queryFn: () => api.get<CardRow[]>('/cards') });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const refresh = () => { for (const k of ['cards', 'employees', 'on-reader']) void client.invalidateQueries({ queryKey: [k] }); };
  const rows = data?.filter((c) => c.state !== 'REVOKED' && `${c.employee?.name ?? ''} ${c.employee?.staffNumber ?? ''} ${c.uid}`.toLowerCase().includes(search.trim().toLowerCase().replaceAll(':', '')));
  return (
    <Page title="Staff cards" description="Give out cards, and block one straight away if it is lost.">
      <div className="space-y-5">
        <GiveCard onSaved={refresh} />
        <Search value={search} onChange={setSearch} label="Search name or card number" />
        <Table
          head={['Person', 'Card number', 'Type', 'Status', 'Korè Enterprise knows', '']} rows={rows} empty={<EmptyState title={search ? 'Nothing matches' : 'No cards given out yet'} />}
          row={(c) => (
            <tr key={c.id}>
              <td className="font-medium">{c.employee?.name ?? <span className="text-muted">Someone at another office</span>}</td><td className="tabular-nums">{showUid(c.uid)}</td><td>{CARD_TECHNOLOGIES[c.technology].label}</td>
              <td><Badge tone={CARD_STATE[c.state].tone}>{CARD_STATE[c.state].label}</Badge>{c.reason && <span className="block text-[13px] text-muted">{c.reason}</span>}</td><td>{c.confirmed ? 'Yes' : <span className="text-warning">Not yet</span>}</td>
              <td className="text-right">{c.state !== 'BLOCKED_HERE' && <Button size="sm" className="text-danger" onClick={() => setBlocking(c)}>Block now</Button>}</td>
            </tr>
          )}
        />
      </div>
      <ConfirmDialog open={!!blocking} onOpenChange={() => setBlocking(null)} danger title={`Block ${blocking?.employee?.name ?? 'this'}${blocking?.employee ? '’s' : ''} card?`} body="It stops working in this office at once, even without the internet. Korè Enterprise is told as soon as it can be reached." reasonLabel="Reason" confirmLabel="Block card" success="Card blocked" onConfirm={(reason) => api.post(`/cards/${blocking!.id}/block`, { reason }).then(refresh)} />
    </Page>
  );
}
