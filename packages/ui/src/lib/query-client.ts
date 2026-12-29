import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@kore/ui/services/api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // Only problems that may pass by themselves are worth another try.
      retry: (count, e) => count < 2 && e instanceof ApiError && (e.status === 0 || e.status >= 500),
    },
  },
});
