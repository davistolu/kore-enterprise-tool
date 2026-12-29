import type { ReactNode } from 'react';
import { CircleAlert, Lock, RotateCw, WifiOff } from 'lucide-react';
import { Button } from '@kore/ui/components/ui/button';
import { ApiError } from '@kore/ui/services/api';

function State({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {icon && <div className="mb-3 text-muted [&_svg]:size-6">{icon}</div>}
      <p className="text-[15px] font-medium">{title}</p>
      {body && <p className="mt-1 max-w-md text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export const EmptyState = State;

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  const retry = onRetry && <Button onClick={onRetry} icon={<RotateCw />}>Try again</Button>;
  if (e?.code === 'offline') return <State icon={<WifiOff />} title="No connection" body={e.message} action={retry} />;
  if (e?.status === 403) return <State icon={<Lock />} title="You don’t have access to this" body="If you need it for your work, ask your administrator." />;
  return <State icon={<CircleAlert />} title="This didn’t load" body={e?.message ?? 'Something went wrong. Please try again.'} action={e?.status === 404 ? undefined : retry} />;
}
