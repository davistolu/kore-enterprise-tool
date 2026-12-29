import { useState } from 'react';
import { Navigate, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { Dialog } from 'radix-ui';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { useNotificationSocket } from '@/features/notifications/use-notifications';
import { useSession } from '@/hooks/use-session';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';

function Shell() {
  const [menuOpen, setMenuOpen] = useState(false);
  useNotificationSocket();
  return (
    <div className="flex h-dvh overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[80] focus:rounded-md focus:bg-brand focus:px-4 focus:py-2 focus:text-white">Skip to content</a>
      <div className="hidden lg:block"><Sidebar /></div>
      <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40 lg:hidden" />
          <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 w-64 outline-none lg:hidden">
            <Dialog.Title className="sr-only">Menu</Dialog.Title>
            <Sidebar drawer onNavigate={() => setMenuOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenMenu={() => setMenuOpen(true)} />
        <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto outline-none"><Outlet /></main>
      </div>
      <ScrollRestoration />
    </div>
  );
}

/** Everything inside needs a signed-in person. */
export function AppShell() {
  const { data, isPending, error, refetch } = useSession();
  const { pathname, search } = useLocation();
  if (isPending) return <div className="grid h-dvh place-items-center" role="status" aria-label="Loading"><img src="/kore-logo.png" alt="" className="h-9 animate-pulse" /></div>;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <Navigate to="/sign-in" replace state={{ from: pathname + search }} />;
  return <Shell />;
}
