import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Badge, Panel, Skeleton } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { fullName, plural } from '@kore/ui/utils/format';

interface Structure {
  companies: { id: string; name: string; kind: string; parentId: string | null; branches: { id: string; name: string; city: string | null; isHeadOffice: boolean }[] }[];
  departments: Node[];
}
interface Node {
  id: string;
  name: string;
  code: string;
  parentId: string | null;
  companyId: string;
  head: { firstName: string; lastName: string } | null;
  _count: { positions: number; users: number };
}

/** Indented lines show who reports to whom. Works at any depth and on narrow screens, unlike a wide chart. */
function Branches({ nodes, parentId, all, companies }: { nodes: Node[]; parentId: string | null; all: Node[]; companies: Map<string, string> }) {
  return (
    <ul className={parentId ? 'ml-5 border-l border-line-strong' : ''}>
      {nodes.map((n) => {
        const children = all.filter((d) => d.parentId === n.id);
        return (
          <li key={n.id} className="relative">
            {parentId && <span aria-hidden className="absolute top-6 left-0 w-4 border-t border-line-strong" />}
            <Link to={`/organisation/departments?search=${encodeURIComponent(n.name)}`} className={`grid items-center gap-x-6 rounded-md py-2 pr-3 hover:bg-sunken md:grid-cols-[minmax(0,1fr)_10rem_11rem] ${parentId ? 'ml-4 pl-3' : 'pl-3'}`}>
              <span><span className="font-medium">{n.name}</span><span className="block text-[13px] text-muted">{companies.get(n.companyId)}</span></span>
              <span className="text-[13px]">{n.head ? fullName(n.head) : <Badge tone="warning">No head yet</Badge>}</span>
              <span className="text-[13px] text-muted">{plural(n._count.positions, 'position')}, {plural(n._count.users, 'account')}</span>
            </Link>
            {children.length > 0 && <Branches nodes={children} parentId={n.id} all={all} companies={companies} />}
          </li>
        );
      })}
    </ul>
  );
}

export function StructurePage() {
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ['organisation', 'structure'], queryFn: () => api.get<Structure>('/organisation/structure') });
  const ids = new Set(data?.departments.map((d) => d.id));
  const roots = data?.departments.filter((d) => !d.parentId || !ids.has(d.parentId)) ?? [];
  return (
    <Page title="Structure" description="How your companies, branches and departments fit together.">
      {isError ? <ErrorState error={error} onRetry={() => void refetch()} /> : (
        <div className="grid items-start gap-5 xl:grid-cols-[5fr_2fr]">
          <Panel title="Departments">
            {isPending ? <div className="space-y-4">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-9" />)}</div> : roots.length ? <Branches nodes={roots} parentId={null} all={data.departments} companies={new Map(data.companies.map((c) => [c.id, c.name]))} /> : <EmptyState title="No departments yet" body="Departments you add will show here with who they report to." />}
          </Panel>
          <Panel title="Companies and branches" flush>
            {isPending && <div className="space-y-4 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>}
            <ul className="divide-y divide-line">
              {data?.companies.map((c) => (
                <li key={c.id} className="px-4 py-3.5">
                  <p className="font-medium">{c.name}</p>
                  <p className="text-[13px] text-muted">{c.kind === 'PARENT' ? 'Parent company' : 'Subsidiary'}</p>
                  {c.branches.map((b) => <p key={b.id} className="mt-1.5 flex items-center gap-2"><MapPin className="size-3.5 shrink-0 text-muted" />{b.name}{b.isHeadOffice && <Badge>Head office</Badge>}</p>)}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </Page>
  );
}
