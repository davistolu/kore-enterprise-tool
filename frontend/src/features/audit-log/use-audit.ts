import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, type Params } from '@kore/ui/services/api';
import type { Page } from '@/types/api';

export interface AuditLog {
  id: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string | null;
  targetLabel: string | null;
  summary: string;
  changes: { field: string; from: string | null; to: string | null }[] | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: string;
}

export const useAuditLogs = (params: Params, enabled = true) =>
  useQuery({ queryKey: ['audit-logs', params], queryFn: () => api.get<Page<AuditLog>>('/audit-logs', params), placeholderData: keepPreviousData, enabled });

export const toEntry = (l: AuditLog) => ({ id: l.id, who: l.actorName, what: l.summary, when: l.createdAt, changes: l.changes });
