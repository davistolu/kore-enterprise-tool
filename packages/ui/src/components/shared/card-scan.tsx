import { useEffect, useRef, useState } from 'react';
import { Nfc } from 'lucide-react';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { NativeSelect } from '@kore/ui/components/ui/input';
import { ApiError } from '@kore/ui/services/api';
import { cn } from '@kore/ui/lib/cn';

export interface ScanReader { id: string; name: string; simulated: boolean; ready: boolean }
export interface ScannedCard { readId: string; uid: string; technology: string | null; simulated: boolean; device: string; holder: string | null }

/** Longest a scan waits for a card. The server uses the same limit. */
const SECONDS = 45;

/** Start scan, hold a card to the reader, see its number. The same steps for a real reader and a simulated one. */
export function CardScan({ readers, scan, read, onRead, typeName, showUid, emptyText }: {
  readers: ScanReader[] | undefined;
  scan: (readerId: string, signal: AbortSignal) => Promise<ScannedCard>;
  read: ScannedCard | null;
  onRead: (r: ScannedCard | null) => void;
  typeName: (technology: string) => string;
  showUid: (uid: string) => string;
  emptyText: string;
}) {
  const [chosen, setChosen] = useState('');
  const [left, setLeft] = useState<number | null>(null);
  const [error, setError] = useState('');
  const running = useRef<AbortController | null>(null);
  const reader = readers?.find((r) => r.id === chosen) ?? readers?.find((r) => r.ready) ?? readers?.[0];
  const scanning = left !== null;
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => {
    if (!scanning) return;
    const t = setInterval(() => setLeft((n) => (n === null ? n : Math.max(0, n - 1))), 1_000);
    return () => clearInterval(t);
  }, [scanning]);

  const start = async () => {
    if (!reader) return;
    const mine = new AbortController();
    running.current = mine;
    setError('');
    onRead(null);
    setLeft(SECONDS);
    try {
      onRead(await scan(reader.id, mine.signal));
    } catch (e) {
      if (!mine.signal.aborted && !(e instanceof ApiError && e.code === 'stopped')) setError((e as Error).message);
    } finally {
      if (running.current === mine) setLeft(null);
    }
  };
  const stop = () => {
    running.current?.abort();
    running.current = null;
    setLeft(null);
  };
  const usable = read?.technology && !read.holder;
  return (
    <div>
      {readers && readers.length > 1 && (
        <label className="mb-3 block"><span className="mb-1.5 block text-[13px] font-medium">Card reader</span>
          <NativeSelect value={reader?.id ?? ''} disabled={scanning} onChange={(e) => { setChosen(e.target.value); setError(''); }}>
            {readers.map((r) => <option key={r.id} value={r.id}>{r.name}{r.simulated && !/simulated/i.test(r.name) ? ' (simulated)' : ''}{r.ready ? '' : ', not connected'}</option>)}
          </NativeSelect>
        </label>
      )}
      <div aria-live="polite" className={cn('flex min-h-24 items-center gap-4 rounded-md border bg-sunken px-4 py-3', scanning ? 'border-brand' : 'border-line-strong')}>
        <Nfc className={cn('size-7 shrink-0', usable ? 'text-success' : scanning ? 'text-brand motion-safe:animate-pulse' : 'text-muted')} />
        {scanning ? (
          <span><span className="block font-medium">{reader?.simulated ? 'Presenting a pretend card…' : `Hold the card on ${reader?.name ?? 'the reader'}`}</span><span className="block text-[13px] text-muted">{reader?.simulated ? 'A simulated reader does this by itself.' : `Already on it? Lift it and put it back. ${left} seconds left.`}</span></span>
        ) : read ? (
          <span><span className="flex items-center gap-2 font-medium tabular-nums">{showUid(read.uid)} {read.simulated && <Badge tone="info">Simulated</Badge>}</span>
            <span className="block text-[13px] text-muted">{read.technology ? typeName(read.technology) : 'This type of card isn’t supported'}, on {read.device}</span>
            {read.holder && <span className="block text-[13px] text-danger">Already belongs to {read.holder}</span>}
          </span>
        ) : <span className="text-muted">{readers && !readers.length ? emptyText : 'Start the scan, then hold the card to the reader.'}</span>}
        <span className="ml-auto shrink-0">{scanning ? <Button onClick={stop}>Stop</Button> : <Button variant={usable ? 'secondary' : 'primary'} disabled={!reader?.ready} onClick={() => void start()}>{read ? 'Scan again' : 'Start scan'}</Button>}</span>
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p>}
      {reader && !reader.ready && !scanning && <p className="mt-2 text-[13px] text-warning">{reader.name} isn’t connected. Check its cable, or choose another reader.</p>}
    </div>
  );
}
