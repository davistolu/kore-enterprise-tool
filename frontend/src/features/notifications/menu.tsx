import { useState } from 'react';
import { Link } from 'react-router';
import { Bell } from 'lucide-react';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Button } from '@kore/ui/components/ui/button';
import { Skeleton } from '@kore/ui/components/ui/display';
import { Popover, PopoverContent, PopoverTrigger } from '@kore/ui/components/ui/menu';
import { NotificationItem } from './item';
import { useMarkRead, useNotifications, useUnreadCount } from './use-notifications';

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const { data: unread = 0 } = useUnreadCount();
  const list = useNotifications(1, 8, open);
  const markRead = useMarkRead();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative">
          <Bell />
          {unread > 0 && <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-gold px-1 text-[10px] font-semibold text-ink">{unread > 9 ? '9+' : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 max-w-[calc(100vw-1.5rem)]">
        <header className="flex h-12 items-center justify-between border-b border-line px-4">
          <h2 className="font-semibold">Notifications</h2>
          {unread > 0 && <Button variant="link" loading={markRead.isPending} onClick={() => markRead.mutate(undefined)}>Mark all as read</Button>}
        </header>
        <div className="max-h-[60vh] divide-y divide-line overflow-y-auto">
          {list.isPending && [1, 2, 3].map((i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/3" /></div>)}
          {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
          {list.data?.data.map((n) => <NotificationItem key={n.id} n={n} onOpen={() => setOpen(false)} />)}
          {list.data?.data.length === 0 && <EmptyState title="You’re up to date" body="New notifications will show here." />}
        </div>
        <Link to="/notifications" onClick={() => setOpen(false)} className="block border-t border-line py-2.5 text-center text-[13px] font-medium text-brand hover:bg-sunken">See all</Link>
      </PopoverContent>
    </Popover>
  );
}
