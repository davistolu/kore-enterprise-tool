import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@kore/ui/services/api';
import type { Me } from '@/types/api';
import type { Permission } from '@/types/permissions';

export const SESSION_KEY = ['session'];

/** Who is signed in. Null means nobody. */
export const useSession = () =>
  useQuery({
    queryKey: SESSION_KEY,
    queryFn: () => api.get<Me>('/auth/me').catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }),
    staleTime: 60_000,
  });

/** For pages behind sign-in, where there is always someone. */
export function useMe(): Me {
  const { data } = useSession();
  if (!data) throw new Error('This page needs a signed-in person.');
  return data;
}

export function useCan() {
  const { data } = useSession();
  return (...anyOf: Permission[]) => anyOf.some((p) => data?.permissions[p] !== undefined);
}

interface Person { user: { id: string } | null; branch: { id: string }; department: { id: string } }

/** Like `useCan`, for one person's record: a permission that only reaches their own team says nothing about anyone else. */
export function useCanFor(who: Person | undefined) {
  const { data: me } = useSession();
  return (permission: Permission) => {
    const scope = me?.permissions[permission];
    if (!me || !who || !scope) return false;
    if (scope === 'ALL' || who.user?.id === me.id) return true;
    if (scope === 'BRANCH') return who.branch.id === me.branch?.id;
    return scope !== 'OWN' && who.department.id === me.department?.id;
  };
}
