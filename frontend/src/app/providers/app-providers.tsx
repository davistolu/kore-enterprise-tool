import { type ReactNode, useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Tooltip } from 'radix-ui';
import { Toaster } from 'sonner';
import { SESSION_KEY } from '@/hooks/use-session';
import { queryClient } from '@kore/ui/lib/query-client';
import { setSignedOutHandler } from '@kore/ui/services/api';

export function AppProviders({ children }: { children: ReactNode }) {
  useEffect(() => setSignedOutHandler(() => queryClient.setQueryData(SESSION_KEY, null)), []);
  return (
    <QueryClientProvider client={queryClient}>
      <Tooltip.Provider delayDuration={300}>{children}</Tooltip.Provider>
      <Toaster position="bottom-right" toastOptions={{ classNames: { toast: '!font-sans !rounded-lg !border-line !shadow-pop', success: '[&_[data-icon]]:!text-success', error: '[&_[data-icon]]:!text-danger' } }} />
    </QueryClientProvider>
  );
}
