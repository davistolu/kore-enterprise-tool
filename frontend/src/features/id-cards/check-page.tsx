import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, CalendarX2, CircleAlert, CirclePause, CircleX, type LucideIcon } from 'lucide-react';
import { useParams } from 'react-router';
import { Button } from '@kore/ui/components/ui/button';
import { Skeleton } from '@kore/ui/components/ui/display';
import { api, ApiError } from '@kore/ui/services/api';
import { dayTime } from '@kore/ui/utils/format';

interface Check { state: 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | 'SUSPENDED'; organisation: string; name: string | null; staffNumber: string | null; position: string | null; department: string | null; validUntil: string | null }

const ANSWER: Record<Check['state'] | 'UNKNOWN' | 'FAILED', { icon: LucideIcon; band: string; title: string; body: string }> = {
  ACTIVE: { icon: BadgeCheck, band: 'bg-brand', title: 'This card is good', body: 'Check that the photo is the person in front of you.' },
  EXPIRED: { icon: CalendarX2, band: 'bg-danger', title: 'This card has expired', body: 'Don’t accept it. The holder can ask Human Resources for a new one.' },
  CANCELLED: { icon: CircleX, band: 'bg-danger', title: 'This card was cancelled', body: 'Don’t accept it. It may have been lost, replaced, or belong to someone who has left.' },
  SUSPENDED: { icon: CirclePause, band: 'bg-danger', title: 'This card is on hold', body: 'Don’t accept it for now. Contact Human Resources.' },
  UNKNOWN: { icon: CircleX, band: 'bg-danger', title: 'This isn’t a real card', body: 'We have no card with this code. If someone showed it to you as their ID, don’t accept it.' },
  FAILED: { icon: CircleAlert, band: 'bg-ink', title: 'The card couldn’t be checked', body: 'Check your connection and try again. Don’t accept the card until this page says it’s good.' },
};

/** Opened by scanning the QR code on a card, usually on a phone and by someone who isn't signed in. */
export function CardCheckPage() {
  const { code = '' } = useParams();
  const { data: c, error, isPending, refetch, dataUpdatedAt, isFetching } = useQuery({ queryKey: ['id-check', code], queryFn: () => api.get<Check>(`/id-check/${encodeURIComponent(code)}`), staleTime: 0, gcTime: 0, retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2 });
  useEffect(() => void (document.title = 'ID card check | Korè'), []);
  // An old answer must never stay up as if it were current, so a failed re-check replaces it.
  const answer = isPending ? null : error ? (error instanceof ApiError && error.status === 404 ? 'UNKNOWN' : 'FAILED') : c.state;
  const a = answer && ANSWER[answer];
  const good = isPending || answer === 'ACTIVE';
  const again = !isPending && (
    <div className={`mt-8 flex flex-wrap items-center gap-4 ${good ? 'text-muted' : 'text-white/85'}`}>
      {dataUpdatedAt > 0 && !error && <span>Checked {dayTime(new Date(dataUpdatedAt).toISOString())}</span>}
      <Button onClick={() => void refetch()} loading={isFetching}>Check again</Button>
    </div>
  );
  // A card that isn't good fills the screen, so the answer can't be missed.
  return (
    <div className={`grid min-h-dvh ${good ? 'max-lg:grid-rows-[auto_1fr] lg:grid-cols-2' : ''}`}>
      <div className={`flex flex-col justify-between px-6 py-6 text-white sm:px-12 lg:py-12 ${a?.band ?? 'bg-brand'}`}>
        <img src="/kore-logo-light-clean.png" alt="Korè" className="h-7 w-auto self-start lg:h-9" />
        <div role="status" className="mt-8 lg:mt-0">
          {a ? <><a.icon className="size-14 lg:size-20" strokeWidth={1.5} /><h1 className="mt-4 text-3xl font-semibold tracking-tight lg:text-5xl">{a.title}</h1><p className="mt-2 max-w-lg text-white/85 lg:text-lg">{a.body}</p></> : <h1 className="text-3xl font-semibold tracking-tight">Checking the card…</h1>}
          {!good && again}
        </div>
        <span aria-hidden className={good ? 'hidden lg:block' : ''} />
      </div>
      {good && <main className="flex flex-col px-6 py-8 sm:px-12 lg:justify-center lg:px-20">
        {isPending ? <div className="space-y-4"><Skeleton className="size-48 rounded-full" /><Skeleton className="h-8 w-64" /><Skeleton className="h-5 w-40" /></div> : answer === 'ACTIVE' && c && (
          <>
            <img src={`/api/v1/id-check/${code}/photo`} alt={`Photo of ${c.name}`} className="size-48 rounded-full border-4 border-gold bg-sunken object-cover lg:size-72" />
            <p className="mt-6 text-3xl font-semibold tracking-tight">{c.name}</p>
            <p className="mt-1 text-lg text-ink-soft">{c.staffNumber}</p>
            <dl className="mt-6 grid max-w-xl gap-x-10 gap-y-4 sm:grid-cols-2">
              {([['Job position', c.position], ['Department', c.department], ['Works at', c.organisation]] as const).map(([k, v]) => v && <div key={k}><dt className="text-[13px] text-muted">{k}</dt><dd className="text-base font-medium">{v}</dd></div>)}
            </dl>
          </>
        )}
        {again}
      </main>}
    </div>
  );
}
