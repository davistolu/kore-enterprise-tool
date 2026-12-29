import { Timeline } from '@kore/ui/components/data-display/details';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Skeleton } from '@kore/ui/components/ui/display';
import { toEntry, useAuditLogs } from './use-audit';

/** The latest history, for one record or for everything. */
export function Activity({ targetId, limit = 25 }: { targetId?: string; limit?: number }) {
  const logs = useAuditLogs({ targetId, pageSize: limit });
  if (logs.isPending) return <div className="space-y-4 p-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-9" />)}</div>;
  if (logs.isError) return <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />;
  return logs.data.data.length ? <Timeline entries={logs.data.data.map(toEntry)} /> : <EmptyState title="No activity yet" />;
}
