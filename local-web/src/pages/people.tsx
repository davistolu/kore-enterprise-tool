import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Badge } from '@kore/ui/components/ui/display';
import { useDebounced } from '@kore/ui/hooks/use-debounced';
import { api } from '@kore/ui/services/api';
import { day } from '@kore/ui/utils/format';
import { useCan } from '@/app/session';
import { CARD_STATE } from '@/labels';
import { Search, Table } from '@/table';
import type { CardRow, Employee } from '@/types';

export function PeoplePage() {
  const can = useCan();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 200);
  const { data, error, refetch } = useQuery({ queryKey: ['employees', term], queryFn: () => api.get<Employee[]>('/employees', { search: term }), placeholderData: keepPreviousData });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return (
    <Page title="People" description="Everyone who works at this office. Add and edit them in Korè Enterprise.">
      <div className="mb-3"><Search value={search} onChange={setSearch} label="Search name, number or department" /></div>
      <Table
        head={['Person', 'Staff number', 'Department', 'Job position', 'Staff card']} rows={data} empty={<EmptyState title={term ? 'Nobody matches' : 'Nobody here yet'} />}
        row={(e) => (
          <tr key={e.id}>
            <td className="font-medium">{e.name}{e.status !== 'ACTIVE' && <Badge tone="warning" className="ml-2">Suspended</Badge>}{e.startsOn > new Date().toISOString().slice(0, 10) && <Badge tone="info" className="ml-2">Starts {day(e.startsOn)}</Badge>}</td><td>{e.staffNumber}</td><td>{e.department}</td><td>{e.position ?? <span className="text-muted">Not set</span>}</td>
            <td>{e.card ? <Badge tone={CARD_STATE[e.card.state as CardRow['state']].tone}>{CARD_STATE[e.card.state as CardRow['state']].label}</Badge> : can('local.cards') && e.status === 'ACTIVE' ? <Link to={`/cards?person=${e.id}&name=${encodeURIComponent(e.name)}`} className="font-medium text-brand hover:underline">Give a card</Link> : <span className="text-muted">None</span>}</td>
          </tr>
        )}
      />
    </Page>
  );
}
