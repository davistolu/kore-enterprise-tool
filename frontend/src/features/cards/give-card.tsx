import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BASIC_CARD_WARNING, CARD_TECHNOLOGIES, type CardTechnology, showUid } from '@kore/contracts';
import { ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { CardScan, type ScannedCard, type ScanReader } from '@kore/ui/components/shared/card-scan';
import { Button } from '@kore/ui/components/ui/button';
import { Skeleton } from '@kore/ui/components/ui/display';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { type Option, Picker } from '@kore/ui/components/ui/picker';
import { api, ApiError } from '@kore/ui/services/api';
import { employeeSource } from '@/services/record-sources';

interface Readers { branch: string; server: { id: string; name: string; connected: boolean } | null; readers: ScanReader[] }

/** Scan a card on a reader at the person's office and give it to them. Works from anywhere, while that office is connected. */
export function GiveCard({ open, onOpenChange, person: fixed }: { open: boolean; onOpenChange: (open: boolean) => void; person?: Option }) {
  const client = useQueryClient();
  const [picked, setPicked] = useState<Option | null>(null);
  const [read, setRead] = useState<ScannedCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState('');
  const person = fixed ?? picked;
  // Asked again now and then, so a reader or office that comes back shows without reloading.
  const { data, error: failed } = useQuery({ queryKey: ['cards', 'readers', person?.id], queryFn: () => api.get<Readers>('/cards/readers', { employeeId: person!.id }), enabled: open && !!person, refetchInterval: 5_000 });
  const close = (o: boolean) => {
    if (!o) {
      setPicked(null);
      setRead(null);
      setError('');
    }
    onOpenChange(o);
  };
  const save = async (replace: boolean) => {
    const r = await api.post<{ saved: boolean }>('/cards', { employeeId: person!.id, readId: read!.readId, replace });
    toast.success(r.saved ? `Card given to ${person!.name}` : `Card given to ${person!.name}. It will show here once the office sends it.`);
    for (const key of ['cards', 'id-cards', 'employees', 'audit-logs']) void client.invalidateQueries({ queryKey: [key] });
    close(false);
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
    <>
      <Dialog
        open={open} onOpenChange={close} title={fixed ? `Give ${fixed.name} a card` : 'Give someone a card'} description="Someone at the office holds the card to the reader while you scan." className="max-w-2xl"
        footer={<><Button onClick={() => close(false)}>Cancel</Button><Button variant="primary" loading={busy} disabled={!person || !read?.technology || !!read.holder} onClick={() => void submit()}>Give this card</Button></>}
      >
        <div className="space-y-5">
          {!fixed && (
            <div>
              <label htmlFor="card-person" className="mb-1.5 block text-[13px] font-medium">Person</label>
              <Picker id="card-person" value={picked} source={employeeSource} placeholder="Choose a person" onChange={(p) => { setPicked(p); setRead(null); setError(''); }} />
            </div>
          )}
          {failed ? <p role="alert" className="text-danger">{failed.message}</p> : !person ? null : !data ? <Skeleton className="h-24" />
            : !data.server ? <p className="rounded-md bg-warning-wash px-3 py-2.5 text-warning">{data.branch} has no office server yet, so there is no reader to scan with. Set one up under Office servers.</p>
            : !data.server.connected ? <p className="rounded-md bg-warning-wash px-3 py-2.5 text-warning">{data.server.name} isn’t connected right now. Check that its computer is on and has internet.</p>
            : <CardScan key={person.id} readers={data.readers} read={read} onRead={(r) => { setRead(r); setError(''); }} showUid={showUid} typeName={(t) => CARD_TECHNOLOGIES[t as CardTechnology].label} emptyText={`No card reader is connected at ${data.server.name}.`} scan={(reader, signal) => api.post<ScannedCard>('/cards/scan', { employeeId: person.id, reader }, signal)} />}
          {error && <p role="alert" className="rounded-md bg-danger-wash px-3 py-2 text-danger">{error}</p>}
          <p className="flex gap-2 text-[13px] text-warning"><ShieldAlert className="size-4 shrink-0" /> NTAG215: {BASIC_CARD_WARNING}</p>
        </div>
      </Dialog>
      <ConfirmDialog open={replacing} onOpenChange={setReplacing} title={`Replace ${person?.name}’s card?`} body="Their old card stops working at once." confirmLabel="Replace card" onConfirm={() => save(true)} />
    </>
  );
}
