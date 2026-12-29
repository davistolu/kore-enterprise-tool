import { useQuery } from '@tanstack/react-query';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { day } from '@kore/ui/utils/format';
import { TitleCell } from '@/components/shared/cells';
import { PanelView } from '@/components/shared/record-view';
import type { Page as PageOf } from '@/types/api';
import { ratingText, type Review, REVIEW_STATUS } from './types';

export function EmployeeAppraisals({ id, name }: { id: string; name: string }) {
  const query = useQuery({ queryKey: ['reviews', { employeeId: id }], queryFn: () => api.get<PageOf<Review>>('/reviews', { employeeId: id, pageSize: 50 }) });
  return (
    <Panel title="Appraisals" flush>
      <PanelView query={query}>
        {({ data }) => data.length === 0 ? <p className="px-4 py-3 text-muted">{name} hasn’t been in an appraisal round yet.</p> : (
          <ul className="divide-y divide-line">{data.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3"><TitleCell to={`/appraisals/${r.id}`} title={r.cycle.name} detail={r.finishedAt ? `Finished ${day(r.finishedAt)}` : `Finish by ${day(r.cycle.dueOn)}`} /><span className="flex items-center gap-4"><span className="text-ink-soft">{ratingText(r.rating)}</span><Badge tone={REVIEW_STATUS[r.status].tone}>{REVIEW_STATUS[r.status].label}</Badge></span></li>)}</ul>
        )}
      </PanelView>
    </Panel>
  );
}
