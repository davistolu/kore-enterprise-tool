import { type LucideIcon, Clock3, CloudUpload, DoorClosed, House, IdCard, LogOut, Menu as MenuIcon, Printer, ScrollText, ScanLine, UsersRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet, useLocation } from 'react-router';
import type { LocalPermission } from '@kore/contracts';
import { EmptyState } from '@kore/ui/components/feedback/states';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { cn } from '@kore/ui/lib/cn';
import { api } from '@kore/ui/services/api';
import { CLOUD } from '@/labels';
import { useLive, useLiveUpdates } from './live';
import { useCan, useServerState, useSession } from './session';

const PAGES: { to: string; label: string; icon: LucideIcon; needs?: LocalPermission }[] = [
  { to: '/', label: 'Overview', icon: House }, { to: '/attendance', label: 'Attendance', icon: Clock3 }, { to: '/people', label: 'People', icon: UsersRound }, { to: '/cards', label: 'Staff cards', icon: IdCard, needs: 'local.cards' },
  { to: '/doors', label: 'Doors', icon: DoorClosed }, { to: '/printing', label: 'Printing', icon: Printer }, { to: '/devices', label: 'Devices', icon: ScanLine }, { to: '/sync', label: 'Sending and receiving', icon: CloudUpload }, { to: '/logs', label: 'Log', icon: ScrollText },
];

export function Shell() {
  useLiveUpdates();
  const live = useLive((s) => s.online);
  const client = useQueryClient();
  const can = useCan();
  const { data: me } = useSession();
  const { data: state } = useServerState();
  const [open, setOpen] = useState(false);
  const path = useLocation().pathname;
  useEffect(() => setOpen(false), [path]);
  if (!me) return null;
  const signOut = () => api.delete('/session').catch(() => {}).then(() => { client.setQueryData(['session'], null); client.removeQueries({ predicate: (q) => !['session', 'state'].includes(String(q.queryKey[0])) }); });
  const nav = (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-2">
      <ul className="space-y-0.5">
        {PAGES.filter((p) => !p.needs || can(p.needs)).map((p) => (
          <li key={p.to}>
            <NavLink to={p.to} end={p.to === '/'} className={({ isActive }) => cn('relative flex h-9 items-center gap-3 rounded-md px-3', isActive ? 'bg-surface font-medium text-brand' : 'text-ink-soft hover:bg-ink/4 hover:text-ink')}>
              {({ isActive }) => <>{isActive && <span aria-hidden className="accent-mark absolute top-1/2 -left-2 h-4 w-2 -translate-y-1/2" />}<p.icon className="size-[18px]" /> {p.label}</>}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
  const who = (
    <div className="border-t border-line px-5 py-3">
      <p className="truncate font-medium">{me.name}</p>
      <button type="button" onClick={() => void signOut()} className="mt-0.5 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"><LogOut className="size-3.5" /> Sign out</button>
    </div>
  );
  return (
    <div className="flex h-dvh">
      <aside className={cn('z-40 flex w-60 shrink-0 flex-col border-r border-line bg-rail max-lg:fixed max-lg:inset-y-0 max-lg:left-0', !open && 'max-lg:hidden')}>
        <div className="flex h-14 items-center justify-between px-5"><span className="flex items-center gap-2.5"><img src="/kore-logo.png" alt="Korè" className="h-6 w-auto" /><span className="mt-1.5 text-[13px] text-muted">Office</span></span><Button variant="ghost" size="icon-sm" aria-label="Close menu" icon={<X />} className="lg:hidden" onClick={() => setOpen(false)} /></div>
        {nav}
        {who}
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-ink/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6 lg:px-8">
          <Button variant="ghost" size="icon" aria-label="Open menu" icon={<MenuIcon />} className="lg:hidden" onClick={() => setOpen(true)} />
          <span className="truncate font-medium">{state?.office}</span>
          <span className="ml-auto flex items-center gap-2">
            {!live && <Badge tone="warning">This page is reconnecting</Badge>}
            {state && <span className="flex items-center gap-2 text-[13px] text-muted"><span className="max-sm:hidden">Korè Enterprise</span> <Badge tone={CLOUD[state.cloud].tone}>{CLOUD[state.cloud].label}</Badge></span>}
          </span>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">{can('local.view') ? <Outlet /> : <EmptyState title="You don’t have access to this office" body="Ask your administrator in Korè Enterprise." />}</main>
      </div>
    </div>
  );
}
