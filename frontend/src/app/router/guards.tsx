import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { EmptyState } from '@kore/ui/components/feedback/states';
import { buttonStyles } from '@kore/ui/components/ui/button';
import { Skeleton } from '@kore/ui/components/ui/display';
import { useCan } from '@/hooks/use-session';
import type { Permission } from '@/types/permissions';

export function PageLoading() {
  return (
    <div className="space-y-4 px-4 pt-6 sm:px-6 lg:px-8" role="status" aria-label="Loading">
      <Skeleton className="h-7 w-52" />
      <Skeleton className="h-4 w-80" />
      <Skeleton className="mt-6 h-96 rounded-lg" />
    </div>
  );
}

const home = <Link to="/" className={buttonStyles()}>Go to Home</Link>;

export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const can = useCan();
  return can(permission) ? children : <EmptyState title="You don’t have access to this page" body="If you need it for your work, ask your administrator." action={home} />;
}

export const NotFound = () => <EmptyState title="This page doesn’t exist" body="The link may be old, or the address may have a typing mistake." action={home} />;
