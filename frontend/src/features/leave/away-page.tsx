import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addMonths, eachDayOfInterval, endOfMonth, format, isWeekend, startOfMonth } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Skeleton } from '@kore/ui/components/ui/display';
import { cn } from '@kore/ui/lib/cn';
import { api } from '@kore/ui/services/api';
import { useUiStore } from '@kore/ui/stores/ui-store';
import { type Holiday, type LeaveRequest, span } from './types';

type Away = Pick<LeaveRequest, 'id' | 'employee' | 'from' | 'to' | 'halfDay'> & { waiting: boolean };
const ISO = 'yyyy-MM-dd';

/** One month at a time: each person away gets a line, so gaps in a team are easy to see before approving more. */
export function AwayPage() {
  const branch = useUiStore((s) => s.branch);
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const all = eachDayOfInterval({ start: month, end: endOfMonth(month) });
  const [from, to] = [format(month, ISO), format(endOfMonth(month), ISO)];
  const { data, error, refetch } = useQuery({ queryKey: ['leave', 'away', from, branch?.id], queryFn: () => api.get<Away[]>('/leave/away', { from, to, branchId: branch?.id }), placeholderData: keepPreviousData });
  const holidays = useQuery({ queryKey: ['leave', 'holidays', from.slice(0, 4)], queryFn: () => api.get<Holiday[]>('/leave/holidays', { year: from.slice(0, 4) }) }).data?.filter((h) => !h.branch || !branch || h.branch.id === branch.id);
  const off = new Map(holidays?.map((h) => [h.day, h.name]));
  const people = Object.values((data ?? []).reduce<Record<string, Away[]>>((all, a) => { (all[a.employee.id] ??= []).push(a); return all; }, {}));
  const today = format(new Date(), ISO);
  return (
    <Page
      title="Who is away" description="Approved leave, and requests still waiting. The kind of leave isn’t shown here."
      actions={
        <div className="flex items-center gap-1.5">
          <Button size="icon" aria-label="Month before" icon={<ChevronLeft />} onClick={() => setMonth(addMonths(month, -1))} /><span className="w-36 text-center font-medium">{format(month, 'MMMM yyyy')}</span><Button size="icon" aria-label="Month after" icon={<ChevronRight />} onClick={() => setMonth(addMonths(month, 1))} />
        </div>
      }
    >
      {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <Skeleton className="h-80 rounded-lg" /> : !people.length ? <div className="rounded-lg border border-line bg-surface"><EmptyState title={`Nobody is away in ${format(month, 'MMMM')}`} body="Leave shows here once someone asks for it." /></div> : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full min-w-4xl table-fixed border-collapse">
              <thead>
                <tr className="bg-sunken text-[13px]">
                  <th className="sticky left-0 z-10 w-52 bg-sunken px-4 py-2 text-left font-medium">Person</th>
                  {all.map((d) => { const k = format(d, ISO); return <th key={k} title={off.get(k)} className={cn('py-1.5 text-center font-normal', isWeekend(d) || off.has(k) ? 'text-muted' : 'text-ink-soft', k === today && 'font-semibold text-brand')}><span className="block text-[11px]">{format(d, 'EEEEE')}</span>{format(d, 'd')}</th>; })}
                </tr>
              </thead>
              <tbody>
                {people.map((list) => (
                  <tr key={list[0].employee.id} className="border-t border-line">
                    <th scope="row" className="sticky left-0 z-10 bg-surface px-4 py-2 text-left font-medium"><Link to={`/people/${list[0].employee.id}`} className="block truncate hover:underline">{list[0].employee.name}</Link><span className="block truncate text-[13px] font-normal text-muted">{list[0].employee.department.name}</span></th>
                    {all.map((d) => {
                      const k = format(d, ISO);
                      const a = list.find((x) => x.from <= k && x.to >= k);
                      const quiet = isWeekend(d) || off.has(k);
                      return (
                        <td key={k} className={cn('h-12 p-0', quiet && 'bg-sunken')}>
                          {a && <span title={`${span(a.from, a.to)}${a.halfDay ? ', half a day' : ''}${a.waiting ? ', waiting for an answer' : ''}`} className={cn('block h-6', a.waiting ? 'border-y-2 border-dashed border-warning bg-warning-wash' : 'bg-brand', quiet && 'opacity-40', (k === a.from || k === from) && 'ml-0.5 rounded-l', (k === a.to || k === to) && 'mr-0.5 rounded-r')} ><span className="sr-only">{a.waiting ? 'Waiting' : 'Away'}</span></span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-ink-soft"><span className="flex items-center gap-2"><span className="h-3 w-6 rounded-sm bg-brand" /> Away</span><span className="flex items-center gap-2"><span className="h-3 w-6 rounded-sm border-y-2 border-dashed border-warning bg-warning-wash" /> Waiting for an answer</span><span className="flex items-center gap-2"><span className="h-3 w-6 rounded-sm border border-line bg-sunken" /> Weekend or public holiday</span></p>
        </>
      )}
    </Page>
  );
}
