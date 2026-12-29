import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Ellipsis, KeyRound, Link2, LogOut, Pencil, RotateCcw } from 'lucide-react';
import { useParams } from 'react-router';
import { toast } from 'sonner';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel, Skeleton, Tab, TabList, TabPanel, Tabs } from '@kore/ui/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuLine, MenuTrigger } from '@kore/ui/components/ui/menu';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { Activity } from '@/features/audit-log/activity';
import { LinkDialog } from '@/components/shared/link-dialog';
import { useCan, useMe } from '@/hooks/use-session';
import { api } from '@kore/ui/services/api';
import { ago, dayTime, fullName } from '@kore/ui/utils/format';
import { RoleChecklist } from './role-checklist';
import { type User, USER_STATUS } from './types';
import { UserForm } from './user-form';

function RolesDialog({ user, open, onClose, onSaved }: { user: User; open: boolean; onClose: () => void; onSaved: () => void }) {
  const [ids, setIds] = useState(user.roles.map((r) => r.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await api.put(`/users/${user.id}/roles`, { roleIds: ids });
      toast.success('Roles saved. The change applies straight away.');
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()} title={`Roles for ${fullName(user)}`} description="You can only give access you have yourself." footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void save()}>Save roles</Button></>}>
      {error && <p role="alert" className="mb-3 rounded-md bg-danger-wash px-3 py-2 text-danger">{error}</p>}
      <RoleChecklist value={ids} onChange={setIds} />
    </Dialog>
  );
}

type Action = 'edit' | 'roles' | 'suspend' | 'reactivate' | 'link' | 'sign-out';

export function UserPage() {
  const { id = '' } = useParams();
  const me = useMe();
  const can = useCan();
  const client = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const { data: u, isPending, error, refetch } = useQuery({ queryKey: ['users', id], queryFn: () => api.get<User>(`/users/${id}`) });
  if (isPending) return <div className="space-y-4 p-8"><Skeleton className="h-8 w-64" /><Skeleton className="h-60 rounded-lg" /></div>;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const name = fullName(u);
  const self = u.id === me.id;
  const invited = u.status === 'INVITED';
  const suspended = u.status === 'SUSPENDED';
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['users'] });
    void client.invalidateQueries({ queryKey: ['audit-logs'] });
  };
  const run = (path: string, body?: object) => () => api.post(`/users/${u.id}/${path}`, body).then(refresh);
  const close = () => setAction(null);
  const mayEdit = can('users.update');
  const maySuspend = can('users.suspend') && !self;

  return (
    <Page
      title={name} description={u.email} meta={<Badge tone={USER_STATUS[u.status].tone}>{USER_STATUS[u.status].label}</Badge>}
      actions={
        <>
          {mayEdit && !self && <Button icon={<KeyRound />} onClick={() => setAction('roles')}>Change roles</Button>}
          {mayEdit && <Button icon={<Pencil />} onClick={() => setAction('edit')}>Edit</Button>}
          {(can('users.create', 'users.update') || maySuspend) && (
            <Menu>
              <MenuTrigger asChild><Button size="icon" aria-label="More actions" icon={<Ellipsis />} /></MenuTrigger>
              <MenuContent>
                {!suspended && can('users.create', 'users.update') && <MenuItem onSelect={() => setAction('link')}><Link2 /> {invited ? 'Get invitation link' : 'Get password link'}</MenuItem>}
                {maySuspend && !suspended && !invited && <MenuItem onSelect={() => setAction('sign-out')}><LogOut /> Sign out everywhere</MenuItem>}
                {maySuspend && <><MenuLine />{suspended ? <MenuItem onSelect={() => setAction('reactivate')}><RotateCcw /> Reactivate account</MenuItem> : <MenuItem danger onSelect={() => setAction('suspend')}><Ban /> Suspend account</MenuItem>}</>}
              </MenuContent>
            </Menu>
          )}
        </>
      }
    >
      {suspended && <p className="mb-5 rounded-md bg-danger-wash px-4 py-3 text-danger">This account is suspended, so {u.firstName} can’t sign in.{u.suspendedReason && ` Reason: ${u.suspendedReason}`}</p>}
      <Tabs defaultValue="overview">
        <TabList>
          <Tab value="overview">Overview</Tab>
          {can('audit.view') && <Tab value="activity">Activity</Tab>}
        </TabList>
        <TabPanel value="overview" className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
          <Panel title="Account">
            <DetailList items={[['Email', u.email], ['Phone', u.phone], ['Department', u.department?.name], ['Branch', u.branch?.name], ['Two-step sign-in', u.mfaEnabled ? 'On' : 'Off'], ['Last signed in', u.lastSignInAt ? `${dayTime(u.lastSignInAt)} (${ago(u.lastSignInAt)})` : 'Never'], ['Added', dayTime(u.createdAt)], ...(u.lockedUntil && Date.parse(u.lockedUntil) > Date.now() ? [['Locked until', dayTime(u.lockedUntil)] as [string, string]] : [])]} />
          </Panel>
          <Panel title="Roles">
            {u.roles.length ? <ul className="space-y-2">{u.roles.map((r) => <li key={r.id} className="font-medium">{r.name}</li>)}</ul> : <p className="text-muted">No roles yet, so {u.firstName} can only see their own account.</p>}
          </Panel>
        </TabPanel>
        <TabPanel value="activity"><Panel title="Changes to this account" flush><Activity targetId={u.id} /></Panel></TabPanel>
      </Tabs>

      <UserForm key={`edit-${action === 'edit'}`} user={u} open={action === 'edit'} onClose={close} onSaved={refresh} />
      <RolesDialog key={`roles-${action === 'roles'}`} user={u} open={action === 'roles'} onClose={close} onSaved={refresh} />
      <ConfirmDialog open={action === 'suspend'} onOpenChange={close} danger title={`Suspend ${name}?`} body="They’ll be signed out straight away and won’t be able to sign in until you reactivate the account." reasonLabel="Reason" confirmLabel="Suspend account" success="Account suspended" onConfirm={(reason) => run('suspend', { reason })()} />
      <ConfirmDialog open={action === 'reactivate'} onOpenChange={close} title={`Reactivate ${name}?`} body="They’ll be able to sign in again with the same roles." confirmLabel="Reactivate" success="Account reactivated" onConfirm={run('reactivate')} />
      <LinkDialog open={action === 'link'} onClose={close} title={invited ? `Invitation for ${name}` : `New password for ${name}`} body={invited ? 'Copy this and send it to them. They choose a password and can sign in straight away.' : 'Copy this and send it only to them. Whoever opens it can choose a new password for this account.'} source={`users/${u.id}/link`} />
      <ConfirmDialog open={action === 'sign-out'} onOpenChange={close} title={`Sign ${name} out everywhere?`} body="Every device they’re using will be signed out. They can sign in again with their password." confirmLabel="Sign out" success="Signed out everywhere" onConfirm={run('sign-out-everywhere')} />
    </Page>
  );
}
