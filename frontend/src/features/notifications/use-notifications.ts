import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@kore/ui/services/api';
import type { Page } from '@/types/api';

export interface Notification {
  id: string;
  category: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const KEY = ['notifications'];

export const useUnreadCount = () => useQuery({ queryKey: [...KEY, 'count'], queryFn: () => api.get<{ count: number }>('/notifications/unread-count'), refetchInterval: 120_000, select: (d) => d.count });

export const useNotifications = (page: number, pageSize: number, enabled = true) =>
  useQuery({ queryKey: [...KEY, 'list', page, pageSize], queryFn: () => api.get<Page<Notification>>('/notifications', { page, pageSize }), enabled });

export function useMarkRead() {
  const client = useQueryClient();
  return useMutation({ mutationFn: (ids?: string[]) => api.post('/notifications/read', { ids }), onSuccess: () => client.invalidateQueries({ queryKey: KEY }) });
}

/** Refreshes notifications the moment something new arrives. The regular check above covers a lost connection. */
export function useNotificationSocket() {
  const client = useQueryClient();
  useEffect(() => {
    let socket: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wait = 2_000;
    let stopped = false;
    const connect = () => {
      socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws/notifications`);
      socket.onopen = () => void (wait = 2_000);
      socket.onmessage = () => void client.invalidateQueries({ queryKey: KEY });
      socket.onclose = () => {
        if (stopped) return;
        // Waits longer after each failure, up to a minute.
        timer = setTimeout(connect, wait);
        wait = Math.min(wait * 2, 60_000);
      };
    };
    // Delayed so React's double mount in development doesn't open and drop a connection.
    timer = setTimeout(connect, 300);
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [client]);
}
