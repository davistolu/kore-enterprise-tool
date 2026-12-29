import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

/** Keeps a list's page, sort, search and filters in the address bar, so links, refresh and Back all work. */
export function useListState(defaultSort: string) {
  const [params, setParams] = useSearchParams();
  const values = useMemo(() => Object.fromEntries(params), [params]);

  const set = useCallback(
    (changes: Record<string, string | number | null | undefined>) =>
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          // Any change other than turning the page starts again from the first page.
          if (!('page' in changes)) next.delete('page');
          for (const [k, v] of Object.entries(changes)) {
            if (v === null || v === undefined || v === '') next.delete(k);
            else next.set(k, String(v));
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return { values, set, page: Math.max(1, Number(values.page) || 1), pageSize: Number(values.pageSize) || 25, sort: values.sort ?? defaultSort, search: values.search ?? '' };
}
export type ListState = ReturnType<typeof useListState>;
