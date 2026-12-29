import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { TextField } from '@kore/ui/components/forms/fields';
import { FormError, showServerErrors } from '@kore/ui/components/forms/form-drawer';
import { Can } from '@/components/shared/can';
import { Page } from '@kore/ui/components/shared/page';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Checkbox, Tip } from '@kore/ui/components/ui/controls';
import { Badge, Panel, Skeleton } from '@kore/ui/components/ui/display';
import { NativeSelect } from '@kore/ui/components/ui/input';
import { useCan, useMe } from '@/hooks/use-session';
import { optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import type { Permission, Scope } from '@/types/permissions';
import { plural } from '@kore/ui/utils/format';
import { useRoles } from '../users/use-roles';

export function RolesPage() {
  const roles = useRoles();
  return (
    <Page title="Roles" description="A role is a set of things people can see and do. One person can have several." actions={<Can permission="roles.manage"><Link to="/settings/roles/new" className={buttonStyles({ variant: 'primary' })}><Plus /> Add role</Link></Can>}>
      {roles.isError ? <ErrorState error={roles.error} onRetry={() => void roles.refetch()} /> : (
        <Panel flush>
          <ul className="grid lg:grid-cols-2 lg:[&>li:nth-child(odd)]:border-r">
            {roles.isPending && Array.from({ length: 8 }, (_, i) => <li key={i} className="border-b border-line p-4"><Skeleton className="h-10" /></li>)}
            {roles.data?.map((r) => (
              <li key={r.id} className="-mb-px border-b border-line">
                <Link to={`/settings/roles/${r.id}`} className="flex items-center justify-between gap-5 px-4 py-3.5 hover:bg-sunken">
                  <span className="min-w-0"><span className="flex items-center gap-1.5 font-medium">{r.name}{r.isLocked && <Lock className="size-3.5 text-muted" />}</span><span className="block text-[13px] text-muted">{r.description}</span></span>
                  <span className="shrink-0 text-right text-[13px] text-muted"><span className="block text-ink">{plural(r.userCount, 'person', 'people')}</span>{plural(r.permissionCount, 'permission')}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </Page>
  );
}

interface PermissionInfo {
  key: Permission;
  module: string;
  label: string;
  description: string | null;
  sensitive: boolean;
  scoped: boolean;
}
interface RoleDetail {
  id: string;
  name: string;
  description: string | null;
  isLocked: boolean;
  userCount: number;
  permissions: { key: Permission; scope: Scope }[];
}
type Grants = Partial<Record<Permission, Scope>>;

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'OWN', label: 'Their own records' },
  { value: 'DEPARTMENT', label: 'Their department' },
  { value: 'BRANCH', label: 'Their branch' },
  { value: 'ALL', label: 'Everyone' },
];
const RANK: Record<Scope, number> = { OWN: 0, DEPARTMENT: 1, BRANCH: 2, ALL: 3 };

function PermissionGroup({ module, items, grants, onChange, readOnly }: { module: string; items: PermissionInfo[]; grants: Grants; onChange: (g: Grants) => void; readOnly: boolean }) {
  const mine = useMe().permissions;
  const available = items.filter((p) => mine[p.key]);
  const on = items.filter((p) => grants[p.key]).length;
  const all = available.length > 0 && available.every((p) => grants[p.key]);
  const set = (keys: PermissionInfo[], checked: boolean) => {
    const next = { ...grants };
    for (const p of keys) {
      if (checked) next[p.key] ??= p.scoped ? mine[p.key] : 'ALL';
      else delete next[p.key];
    }
    onChange(next);
  };
  return (
    <Panel title={module} description={`${on} of ${items.length} allowed`} action={!readOnly && available.length > 1 && <Button size="sm" variant="ghost" onClick={() => set(available, !all)}>{all ? 'Clear all' : 'Allow all'}</Button>} flush>
      <ul className="divide-y divide-line">
        {items.map((p) => {
          const held = mine[p.key];
          const box = <Checkbox aria-label={p.label} className="mt-0.5" checked={Boolean(grants[p.key])} disabled={readOnly || !held} onCheckedChange={(c) => set([p], c === true)} />;
          return (
            <li key={p.key} className="flex flex-wrap items-start justify-between gap-3 px-4 py-2.5">
              <div className="flex gap-3">
                {!readOnly && !held ? <Tip label="You don’t have this permission, so you can’t give it to others."><span>{box}</span></Tip> : box}
                <div>
                  <p className="flex items-center gap-1.5">{p.label}{p.sensitive && <Tip label="Powerful or private. Give this to few people."><TriangleAlert className="size-3.5 text-warning" /></Tip>}</p>
                  {p.description && <p className="text-[13px] text-muted">{p.description}</p>}
                </div>
              </div>
              {p.scoped && grants[p.key] && (
                <NativeSelect aria-label={`${p.label}: applies to`} className="h-8 w-44 text-[13px]" disabled={readOnly || !held} value={grants[p.key]} onChange={(e) => onChange({ ...grants, [p.key]: e.target.value as Scope })}>
                  {SCOPES.map((s) => <option key={s.value} value={s.value} disabled={Boolean(held) && RANK[s.value] > RANK[held!]}>{s.label}</option>)}
                </NativeSelect>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

const schema = z.object({ name: requiredText(60).min(2, 'Use at least 2 characters.'), description: optionalText(300) });

function RoleEditor({ role, catalogue }: { role: RoleDetail | null; catalogue: PermissionInfo[] }) {
  const can = useCan();
  const me = useMe();
  const client = useQueryClient();
  const navigate = useNavigate();
  const initial = useMemo<Grants>(() => (role?.isLocked ? Object.fromEntries(catalogue.map((p) => [p.key, 'ALL'])) : Object.fromEntries(role?.permissions.map((p) => [p.key, p.scope]) ?? [])), [role, catalogue]);
  const [grants, setGrants] = useState(initial);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: role?.name ?? '', description: role?.description ?? '' } });
  const holdsIt = !me.isSuperAdmin && me.roles.some((r) => r.id === role?.id);
  const readOnly = !can('roles.manage') || Boolean(role?.isLocked) || holdsIt;
  const changed = form.formState.isDirty || JSON.stringify(Object.entries(grants).sort()) !== JSON.stringify(Object.entries(initial).sort());
  const modules = [...new Set(catalogue.map((p) => p.module))];

  const save = form.handleSubmit(async (v) => {
    setError('');
    const body = { ...v, permissions: Object.entries(grants).map(([key, scope]) => ({ key, scope })) };
    try {
      if (role) await api.patch(`/roles/${role.id}`, body);
      else {
        const { id } = await api.post<{ id: string }>('/roles', body);
        void navigate(`/settings/roles/${id}`, { replace: true });
      }
      void client.invalidateQueries({ queryKey: ['roles'] });
      form.reset(v);
      toast.success(role ? 'Role saved. It applies straight away.' : 'Role added');
    } catch (e) {
      setError(showServerErrors(e, form));
      window.document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  return (
    <Page
      title={role?.name ?? 'Add role'} description={role ? `${plural(role.userCount, 'person has', 'people have')} this role.` : 'Name the role, then choose what it allows.'} meta={role?.isLocked && <Badge>Can’t be changed</Badge>}
      actions={!readOnly && <>{role && <Button icon={<Trash2 />} onClick={() => setDeleting(true)}>Delete</Button>}<Button variant="primary" disabled={!changed} loading={form.formState.isSubmitting} onClick={() => void save()}>{role ? 'Save changes' : 'Add role'}</Button></>}
    >
      <FormError message={error} />
      {role?.isLocked && <p className="mb-5 rounded-md bg-gold-wash px-4 py-3">This role always has every permission, including new ones. Keep it to one or two people.</p>}
      {holdsIt && <p className="mb-5 rounded-md bg-gold-wash px-4 py-3">You have this role yourself, so someone else needs to change it.</p>}
      {!readOnly && (
        <Panel title="About this role" className="mb-5">
          <form onSubmit={save} noValidate className="grid gap-4 md:grid-cols-[1fr_2fr]">
            <TextField control={form.control} name="name" label="Name" required />
            <TextField control={form.control} name="description" label="What it’s for" />
            <button type="submit" hidden />
          </form>
        </Panel>
      )}
      <div className="columns-1 gap-5 xl:columns-2 [&>section]:mb-5 [&>section]:break-inside-avoid">
        {modules.map((m) => <PermissionGroup key={m} module={m} items={catalogue.filter((p) => p.module === m)} grants={grants} onChange={setGrants} readOnly={readOnly} />)}
      </div>
      {role && <ConfirmDialog open={deleting} onOpenChange={setDeleting} danger title={`Delete ${role.name}?`} body="This can’t be undone. A role that people still have can’t be deleted." confirmLabel="Delete role" success="Role deleted" onConfirm={async () => { await api.delete(`/roles/${role.id}`); await client.invalidateQueries({ queryKey: ['roles', 'all'] }); void navigate('/settings/roles'); }} />}
    </Page>
  );
}

const useCatalogue = () => useQuery({ queryKey: ['permission-catalogue'], queryFn: () => api.get<PermissionInfo[]>('/roles/permissions'), staleTime: Infinity });
const Loading = () => <div className="space-y-5 p-8"><Skeleton className="h-8 w-56" /><Skeleton className="h-32 rounded-lg" /><Skeleton className="h-64 rounded-lg" /></div>;

export function RolePage() {
  const { id = '' } = useParams();
  const role = useQuery({ queryKey: ['roles', id], queryFn: () => api.get<RoleDetail>(`/roles/${id}`) });
  const catalogue = useCatalogue();
  const error = role.error ?? catalogue.error;
  if (error) return <ErrorState error={error} onRetry={() => { void role.refetch(); void catalogue.refetch(); }} />;
  // Keyed by load time so the editor starts from what was last saved.
  return role.data && catalogue.data ? <RoleEditor key={`${id}-${role.dataUpdatedAt}`} role={role.data} catalogue={catalogue.data} /> : <Loading />;
}

export function NewRolePage() {
  const catalogue = useCatalogue();
  if (catalogue.error) return <ErrorState error={catalogue.error} onRetry={() => void catalogue.refetch()} />;
  return catalogue.data ? <RoleEditor role={null} catalogue={catalogue.data} /> : <Loading />;
}
