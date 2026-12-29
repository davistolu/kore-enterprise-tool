import { Link, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, CircleHelp, LogOut, Menu as MenuIcon, Plus, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Tip } from '@kore/ui/components/ui/controls';
import { Avatar } from '@kore/ui/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuLine, MenuTrigger } from '@kore/ui/components/ui/menu';
import { Picker } from '@kore/ui/components/ui/picker';
import { SESSION_KEY, useCan, useMe } from '@/hooks/use-session';
import { QUICK_ACTIONS } from '@/lib/navigation';
import { api } from '@kore/ui/services/api';
import { recordSource } from '@/services/record-sources';
import { useUiStore } from '@kore/ui/stores/ui-store';
import { fullName } from '@kore/ui/utils/format';
import { NotificationsMenu } from '@/features/notifications/menu';
import { Breadcrumbs } from './breadcrumbs';
import { CommandMenu } from './command-menu';

function QuickActions() {
  const can = useCan();
  const navigate = useNavigate();
  const actions = QUICK_ACTIONS.filter((a) => can(a.permission));
  if (!actions.length) return null;
  return (
    <Menu>
      <MenuTrigger asChild><Button variant="primary" icon={<Plus />}><span className="max-sm:sr-only">New</span></Button></MenuTrigger>
      <MenuContent>
        <MenuLabel>Add new</MenuLabel>
        {actions.map((a) => <MenuItem key={a.to} onSelect={() => void navigate(a.to)}>{a.label}</MenuItem>)}
      </MenuContent>
    </Menu>
  );
}

function BranchSelector() {
  const can = useCan();
  const { branch, setBranch } = useUiStore();
  if (!can('organisation.view')) return null;
  return (
    <div className="relative max-xl:hidden">
      <Building2 className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted" />
      <Picker aria-label="Show one branch" value={branch} onChange={(o) => setBranch(o && { id: o.id, name: o.name })} source={recordSource('branches')} placeholder="All branches" noneLabel="All branches" className="w-52 pl-9" />
    </div>
  );
}

function ProfileMenu() {
  const me = useMe();
  const client = useQueryClient();
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => api.post('/auth/sign-out'),
    onSuccess: () => {
      client.clear();
      client.setQueryData(SESSION_KEY, null);
      void navigate('/sign-in', { replace: true });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Menu>
      <MenuTrigger aria-label="Your account" className="rounded-full"><Avatar name={fullName(me)} size={34} /></MenuTrigger>
      <MenuContent className="w-64">
        <div className="px-2.5 py-2">
          <p className="truncate font-medium">{fullName(me)}</p>
          <p className="truncate text-[13px] text-muted">{me.email}</p>
          <p className="mt-1 truncate text-[13px] text-muted">{me.roles.map((r) => r.name).join(', ') || 'No role yet'}</p>
        </div>
        <MenuLine />
        <MenuItem onSelect={() => void navigate('/account')}><UserRound /> My account</MenuItem>
        <MenuItem onSelect={() => void navigate('/help')}><CircleHelp /> Help</MenuItem>
        <MenuLine />
        <MenuItem disabled={signOut.isPending} onSelect={() => signOut.mutate()}><LogOut /> Sign out</MenuItem>
      </MenuContent>
    </Menu>
  );
}

export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:px-6 lg:px-8">
      <Button variant="ghost" size="icon" aria-label="Open menu" icon={<MenuIcon />} onClick={onOpenMenu} className="lg:hidden" />
      <Breadcrumbs />
      <div className="ml-auto flex items-center gap-2">
        <CommandMenu />
        <BranchSelector />
        <QuickActions />
        <Tip label="Help" side="bottom"><Link to="/help" aria-label="Help" className={buttonStyles({ variant: 'ghost', size: 'icon', className: 'max-sm:hidden' })}><CircleHelp /></Link></Tip>
        <NotificationsMenu />
        <ProfileMenu />
      </div>
    </header>
  );
}
