import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, type Tone } from '@kore/ui/components/ui/display';
import { NativeSelect } from '@kore/ui/components/ui/input';
import { api } from '@kore/ui/services/api';
import { dayTime } from '@kore/ui/utils/format';
import { Table } from '@/table';
import type { LogRow } from '@/types';

const LEVELS: Record<LogRow['level'], { label: string; tone: Tone }> = { INFO: { label: 'Note', tone: 'neutral' }, WARNING: { label: 'Warning', tone: 'warning' }, ERROR: { label: 'Problem', tone: 'danger' } };

export function LogsPage() {
  const [level, setLevel] = useState('');
  const q = useInfiniteQuery({ queryKey: ['logs', level], initialPageParam: undefined as number | undefined, queryFn: ({ pageParam }) => api.get<LogRow[]>('/logs', { level, before: pageParam }), getNextPageParam: (last) => (last.length === 100 ? last.at(-1)!.n : undefined), refetchInterval: 30_000 });
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <Page title="Log" description="What happened on this server. Korè Enterprise keeps a copy." actions={<NativeSelect aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)} className="w-auto"><option value="">Everything</option>{Object.entries(LEVELS).map(([v, l]) => <option key={v} value={v}>{l.label}s</option>)}</NativeSelect>}>
      <Table head={['When', 'Level', 'Area', 'What happened', 'Who']} rows={q.data?.pages.flat()} empty={<EmptyState title="Nothing here" />} row={(l) => <tr key={l.n}><td className="whitespace-nowrap">{dayTime(l.at)}</td><td><Badge tone={LEVELS[l.level].tone}>{LEVELS[l.level].label}</Badge></td><td className="whitespace-nowrap">{l.area}</td><td className="w-full">{l.message}</td><td className="whitespace-nowrap">{l.by_name ?? <span className="text-muted">The server</span>}</td></tr>} />
      {q.hasNextPage && <Button className="mt-4" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Show older</Button>}
    </Page>
  );
}
