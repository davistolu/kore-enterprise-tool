import { useQuery } from '@tanstack/react-query';
import { api } from '@kore/ui/services/api';

export interface RoleSummary {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isLocked: boolean;
  userCount: number;
  permissionCount: number;
}
export const useRoles = (enabled = true) => useQuery({ queryKey: ['roles', 'all'], queryFn: () => api.get<RoleSummary[]>('/roles'), enabled });
