import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import type { OnReader, Tap } from '@/types';

/** The last few taps, and whether the page is being kept up to date. */
export const useLive = create<{ online: boolean; taps: (Tap & { id: number })[] }>(() => ({ online: false, taps: [] }));

const REFRESH: Record<string, string[]> = { attendance: ['attendance', 'overview'], devices: ['devices', 'overview', 'doors', 'printing'], print: ['printing'], device: ['devices', 'overview'], door: ['doors', 'overview'], sync: ['sync', 'overview', 'state'], card: ['cards', 'employees'], employee: ['employees', 'attendance', 'overview'], operator: ['session'], office: ['overview', 'state', 'attendance'], shift: ['attendance', 'overview'] };

/** Keeps every open page current. Reconnects by itself, and reloads what it may have missed. */
export function useLiveUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    let ws: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let n = 0;
    const open = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/live`);
      ws.onopen = () => {
        useLive.setState({ online: true });
        void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
      };
      ws.onmessage = (e: MessageEvent<string>) => {
        const m = JSON.parse(e.data) as { type: 'tap'; data: Tap } | { type: 'card-on-reader'; data: OnReader } | { type: 'changed'; data: string };
        if (m.type === 'tap') useLive.setState((s) => ({ taps: [{ ...m.data, id: ++n }, ...s.taps].slice(0, 30) }));
        else if (m.type === 'card-on-reader') void client.invalidateQueries({ queryKey: ['on-reader'] });
        else for (const key of REFRESH[m.data] ?? []) void client.invalidateQueries({ queryKey: [key] });
      };
      ws.onclose = (e) => {
        useLive.setState({ online: false });
        if (e.code === 4401) void client.invalidateQueries({ queryKey: ['session'] });
        if (!stopped) timer = setTimeout(open, 3_000);
      };
    };
    open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [client]);
}
