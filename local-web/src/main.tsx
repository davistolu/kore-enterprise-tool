import { StrictMode, useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Tooltip } from 'radix-ui';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Toaster } from 'sonner';
import { z } from 'zod';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Button } from '@kore/ui/components/ui/button';
import { queryClient } from '@kore/ui/lib/query-client';
import { setSignedOutHandler } from '@kore/ui/services/api';
import { SetUp, SignIn } from '@/app/entrance';
import { useServerState, useSession } from '@/app/session';
import { Shell } from '@/app/shell';
import { AttendancePage } from '@/pages/attendance';
import { CardsPage } from '@/pages/cards';
import { DevicesPage } from '@/pages/devices';
import { DoorsPage } from '@/pages/doors';
import { LogsPage } from '@/pages/logs';
import { OverviewPage } from '@/pages/overview';
import { PeoplePage } from '@/pages/people';
import { PrintingPage } from '@/pages/printing';
import { SyncPage } from '@/pages/sync';
import '@kore/ui/styles.css';

// The page’s security rules forbid building code from text, which zod would otherwise try.
z.config({ jitless: true });

const Broken = () => <EmptyState title="This page stopped working" body="Attendance is still being recorded." action={<Button onClick={() => location.reload()}>Reload</Button>} />;
const router = createBrowserRouter([{
  element: <Shell />, errorElement: <Broken />,
  children: [
    { index: true, element: <OverviewPage /> }, { path: 'attendance', element: <AttendancePage /> }, { path: 'people', element: <PeoplePage /> }, { path: 'cards', element: <CardsPage /> },
    { path: 'doors', element: <DoorsPage /> }, { path: 'printing', element: <PrintingPage /> }, { path: 'devices', element: <DevicesPage /> }, { path: 'sync', element: <SyncPage /> }, { path: 'logs', element: <LogsPage /> }, { path: '*', element: <EmptyState title="This page doesn’t exist" /> },
  ],
}]);

function App() {
  const state = useServerState();
  const session = useSession();
  useEffect(() => setSignedOutHandler(() => queryClient.setQueryData(['session'], null)), []);
  useEffect(() => { if (state.data) document.title = `${state.data.office ?? 'New office'} | Korè Office`; }, [state.data]);
  if (state.isPending || session.isPending) return <div role="status" aria-label="Loading" className="grid h-dvh place-items-center text-muted">Loading…</div>;
  const error = state.error ?? session.error;
  if (!state.data || error) return <ErrorState error={error} onRetry={() => { void state.refetch(); void session.refetch(); }} />;
  if (!state.data.paired) return <SetUp state={state.data} />;
  return session.data ? <RouterProvider router={router} /> : <SignIn state={state.data} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Tooltip.Provider delayDuration={300}><App /></Tooltip.Provider>
      <Toaster position="bottom-right" toastOptions={{ classNames: { toast: '!font-sans !rounded-lg !border-line !shadow-pop', success: '[&_[data-icon]]:!text-success', error: '[&_[data-icon]]:!text-danger' } }} />
    </QueryClientProvider>
  </StrictMode>,
);
