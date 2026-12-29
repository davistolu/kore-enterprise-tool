import type { Option } from '@kore/ui/components/ui/picker';
import type { Page } from '@/types/api';
import { api, type Params } from '@kore/ui/services/api';

interface NamedRecord {
  id: string;
  name?: string;
  title?: string;
  code?: string;
}

/** Fills a picker from any list endpoint: active records only, searched on the server. */
export function recordSource(resource: string, filters: Params = {}): { key: string; load: (search: string) => Promise<Option[]> } {
  return {
    key: `${resource}:${JSON.stringify(filters)}`,
    load: async (search) => {
      const { data } = await api.get<Page<NamedRecord>>(`/${resource}`, { status: 'ACTIVE', pageSize: 30, search, ...filters });
      return data.map((r) => ({ id: r.id, name: r.name ?? r.title ?? '', detail: r.code }));
    },
  };
}

/** Everyone with an account, by name and department. Open to all staff. */
export const colleagueSource = { key: 'colleagues', load: (search: string) => api.get<Option[]>('/users/colleagues', { search }) };
export const employeeSource = { key: 'employees', load: (search: string) => api.get<Option[]>('/employees/options', { search }) };
export const leavePeopleSource = { key: 'leave-people', load: (search: string) => api.get<Option[]>('/leave/people', { search }) };
export const peopleSource = { key: 'people', load: (search: string) => api.get<Option[]>('/users/options', { search }) };
