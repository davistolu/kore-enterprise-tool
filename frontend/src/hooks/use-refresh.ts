import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/** After a change, everything on screen loads again. Records show up on many pages, so naming them one by one misses some.
 * Loading a private link again would make a new one and cancel the copy already sent, so those are left alone. */
export function useRefresh() {
  const client = useQueryClient();
  return useCallback(() => void client.invalidateQueries({ predicate: (q) => !['session', 'made-link'].includes(String(q.queryKey[0])) }), [client]);
}
