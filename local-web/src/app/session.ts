import { useQuery } from '@tanstack/react-query';
import type { LocalPermission } from '@kore/contracts';
import { api, ApiError } from '@kore/ui/services/api';
import type { Operator, State } from '@/types';

export const useServerState = () => useQuery({ queryKey: ['state'], queryFn: () => api.get<State>('/state'), refetchInterval: (q) => (q.state.data?.cloud === 'CONNECTED' ? 20_000 : 3_000) });

/** Who is signed in. Null means nobody. */
export const useSession = () =>
  useQuery({
    queryKey: ['session'],
    staleTime: 60_000,
    queryFn: () => api.get<{ operator: Operator }>('/session').then((s) => s.operator, (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }),
  });

export function useCan() {
  const { data } = useSession();
  return (p: LocalPermission) => !!data?.permissions.includes(p);
}
