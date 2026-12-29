import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { Skeleton } from '@kore/ui/components/ui/display';

/** A page about one record: its loading and failed states, then the record. */
export function RecordView<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data) return <>{children(query.data)}</>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <div className="space-y-5 px-4 pt-5 sm:px-6 lg:px-8" role="status" aria-label="Loading">
      <Skeleton className="h-8 w-72" />
      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]"><Skeleton className="h-72 rounded-lg" /><Skeleton className="h-72 rounded-lg" /></div>
    </div>
  );
}

/** The same for part of a page. */
export function PanelView<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data) return <>{children(query.data)}</>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <Skeleton className="m-4 h-24" />;
}
