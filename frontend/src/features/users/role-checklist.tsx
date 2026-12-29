import { ErrorState } from '@kore/ui/components/feedback/states';
import { Checkbox } from '@kore/ui/components/ui/controls';
import { Skeleton } from '@kore/ui/components/ui/display';
import { useRoles } from './use-roles';

export function RoleChecklist({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const roles = useRoles();
  if (roles.isPending) return <div className="space-y-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10" />)}</div>;
  if (roles.isError) return <ErrorState error={roles.error} onRetry={() => void roles.refetch()} />;
  return (
    <ul className="divide-y divide-line rounded-md border border-line">
      {roles.data.map((r) => (
        <li key={r.id}>
          <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-sunken">
            <Checkbox className="mt-0.5" checked={value.includes(r.id)} onCheckedChange={(on) => onChange(on === true ? [...value, r.id] : value.filter((x) => x !== r.id))} />
            <span><span className="block font-medium">{r.name}</span>{r.description && <span className="block text-[13px] text-muted">{r.description}</span>}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
