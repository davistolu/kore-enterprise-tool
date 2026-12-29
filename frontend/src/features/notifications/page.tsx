import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Panel, Skeleton } from '@kore/ui/components/ui/display';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { NotificationItem } from './item';
import { useMarkRead, useNotifications, useUnreadCount } from './use-notifications';

export function NotificationsPage() {
  const { page, set } = useListState('createdAt:desc');
  const list = useNotifications(page, 25);
  const { data: unread = 0 } = useUnreadCount();
  const markRead = useMarkRead();
  const meta = list.data?.meta;
  return (
    <Page title="Notifications" description={unread ? `${unread} unread` : 'You’re up to date'} actions={unread > 0 && <Button loading={markRead.isPending} onClick={() => markRead.mutate(undefined)}>Mark all as read</Button>}>
      <Panel flush>
        {list.isPending && <div className="space-y-4 p-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10" />)}</div>}
        {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
        <div className="divide-y divide-line">{list.data?.data.map((n) => <NotificationItem key={n.id} n={n} />)}</div>
        {meta?.total === 0 && <EmptyState title="Nothing yet" body="Approvals, changes to your access and other updates will show here." />}
        {meta && meta.totalPages > 1 && (
          <footer className="flex items-center justify-end gap-3 border-t border-line p-3 text-[13px] text-muted">
            <Button size="sm" disabled={page <= 1} onClick={() => set({ page: page - 1 })}>Newer</Button>
            Page {meta.page} of {meta.totalPages}
            <Button size="sm" disabled={page >= meta.totalPages} onClick={() => set({ page: page + 1 })}>Older</Button>
          </footer>
        )}
      </Panel>
    </Page>
  );
}
