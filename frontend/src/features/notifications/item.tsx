import { useNavigate } from 'react-router';
import { cn } from '@kore/ui/lib/cn';
import { ago } from '@kore/ui/utils/format';
import { type Notification, useMarkRead } from './use-notifications';

export function NotificationItem({ n, onOpen }: { n: Notification; onOpen?: () => void }) {
  const navigate = useNavigate();
  const markRead = useMarkRead();
  const open = () => {
    if (!n.readAt) markRead.mutate([n.id]);
    if (n.link) void navigate(n.link);
    onOpen?.();
  };
  return (
    <button type="button" onClick={open} className="flex w-full gap-3 px-4 py-3 text-left hover:bg-sunken">
      <span aria-label={n.readAt ? undefined : 'Unread'} className={cn('mt-1.5 size-2 shrink-0 rounded-full', !n.readAt && 'bg-gold')} />
      <span className="min-w-0">
        <span className={cn('block', !n.readAt && 'font-medium')}>{n.title}</span>
        {n.body && <span className="block text-[13px] text-ink-soft">{n.body}</span>}
        <span className="text-[13px] text-muted">{ago(n.createdAt)}</span>
      </span>
    </button>
  );
}
