import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Avatar, Badge } from '@kore/ui/components/ui/display';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { useCan } from '@/hooks/use-session';
import { api } from '@kore/ui/services/api';
import { useUiStore } from '@kore/ui/stores/ui-store';
import type { Page as PageOf } from '@/types/api';
import { ago, day, fullName } from '@kore/ui/utils/format';
import { type User, USER_STATUS } from './types';
import { useRoles } from './use-roles';
import { LinkDialog, type MadeLink } from '@/components/shared/link-dialog';
import { UserForm } from './user-form';

const COLUMNS: Column<User>[] = [
  { id: 'name', header: 'Name', sort: 'name', className: 'whitespace-nowrap', cell: (u) => <span className="flex items-center gap-3"><Avatar name={fullName(u)} /><span><span className="block font-medium">{fullName(u)}</span><span className="block text-[13px] text-muted">{u.email}</span></span></span> },
  { id: 'roles', header: 'Roles', cell: (u) => u.roles.map((r) => r.name).join(', ') },
  { id: 'department', header: 'Department', cell: (u) => u.department?.name },
  { id: 'branch', header: 'Branch', cell: (u) => u.branch?.name },
  { id: 'mfa', header: 'Two-step sign-in', cell: (u) => (u.mfaEnabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>) },
  { id: 'lastSignIn', header: 'Last signed in', sort: 'lastSignInAt', cell: (u) => (u.lastSignInAt ? ago(u.lastSignInAt) : <span className="text-muted">Never</span>) },
  { id: 'created', header: 'Added', sort: 'createdAt', hiddenByDefault: true, cell: (u) => day(u.createdAt) },
  { id: 'status', header: 'Status', sort: 'status', cell: (u) => <Badge tone={USER_STATUS[u.status].tone}>{USER_STATUS[u.status].label}</Badge> },
];

export function UsersPage() {
  const can = useCan();
  const navigate = useNavigate();
  const client = useQueryClient();
  const list = useListState('name:asc');
  const branch = useUiStore((s) => s.branch);
  const roles = useRoles(can('roles.view', 'users.create', 'users.update'));
  const { status, roleId } = list.values;
  const filters = { search: list.search, status, roleId, branchId: branch?.id };
  const all = { ...filters, page: list.page, pageSize: list.pageSize, sort: list.sort };
  const query = useQuery({ queryKey: ['users', 'list', all], queryFn: () => api.get<PageOf<User>>('/users', all), placeholderData: keepPreviousData });
  const adding = can('users.create') && list.values.new === '1';
  const [link, setLink] = useState<MadeLink | null>(null);
  const invite = can('users.create') && <Button variant="primary" icon={<UserPlus />} onClick={() => list.set({ new: '1' })}>Invite a person</Button>;
  return (
    <Page title="User accounts" description="Who can sign in, and what they can do." actions={invite}>
      <DataTable
        name="users" columns={COLUMNS} query={query} list={list} noun={['account', 'accounts']} searchPlaceholder="Search name or email" filterKeys={['status', 'roleId']}
        filters={
          <>
            {roles.data && <FilterSelect label="Role" value={roleId} onChange={(v) => list.set({ roleId: v })} options={roles.data.map((r) => ({ value: r.id, label: r.name }))} />}
            <FilterSelect label="Status" value={status} onChange={(v) => list.set({ status: v })} options={Object.entries(USER_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
          </>
        }
        onRowClick={(u) => void navigate(`/settings/users/${u.id}`)}
        exportTo={can('users.export') ? { path: '/users/export', params: filters } : undefined}
        empty={{ title: 'No accounts yet', body: 'Invite people so they can sign in.', action: invite }}
      />
      <UserForm key={String(adding)} user={null} open={adding} onClose={() => list.set({ new: null })} onSaved={(made) => { void client.invalidateQueries({ queryKey: ['users'] }); if (made) setLink(made); }} />
      <LinkDialog open={!!link} onClose={() => setLink(null)} link={link ?? undefined} title="Account added" body="Copy this and send it to them. They choose a password and can sign in straight away." />
    </Page>
  );
}
