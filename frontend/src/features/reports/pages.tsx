import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Download, FileText } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { FilterSelect } from '@kore/ui/components/data-display/data-table';
import { FigureStrip } from '@kore/ui/components/data-display/details';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { DatePicker } from '@kore/ui/components/ui/date-picker';
import { Panel, Skeleton } from '@kore/ui/components/ui/display';
import { NativeSelect } from '@kore/ui/components/ui/input';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { cn } from '@kore/ui/lib/cn';
import { api, download } from '@kore/ui/services/api';
import { day, money, number, plural } from '@kore/ui/utils/format';
import { Chart, type ChartData } from '@/components/charts/charts';
import { PanelView } from '@/components/shared/record-view';
import { today } from '@/lib/values';
import type { Page as PageOf, Ref } from '@/types/api';

type Kind = 'text' | 'number' | 'money' | 'date' | 'percent';
interface Listed { key: string; title: string; about: string; filters: ('dates' | 'branch' | 'department')[]; statuses: { value: string; label: string }[] }
interface Report { title: string; figures: { label: string; value: number; kind: Kind }[]; charts: ChartData[]; columns: { label: string; kind: Kind }[]; rows: (string | number | null)[][]; note?: string }

const useReports = () => useQuery({ queryKey: ['reports'], queryFn: () => api.get<Listed[]>('/reports') });

export function ReportsPage() {
  const query = useReports();
  return (
    <Page title="Reports" description="Figures, charts and full lists you can filter and download.">
      <PanelView query={query}>
        {(rows) => rows.length === 0 ? <div className="rounded-lg border border-line bg-surface"><EmptyState title="No reports for you" body="Each report needs access to what is in it." /></div> : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {rows.map((r) => <li key={r.key}><Link to={`/reports/${r.key}`} className="flex items-center gap-4 px-4 py-3.5 hover:bg-sunken"><span className="w-48 font-medium">{r.title}</span><span className="flex-1 text-ink-soft">{r.about}</span><ArrowRight className="size-4 shrink-0 text-muted" /></Link></li>)}
          </ul>
        )}
      </PanelView>
    </Page>
  );
}

const show = (v: string | number | null, kind: Kind) => (v === null || v === '' ? '' : kind === 'money' ? money(Number(v)) : kind === 'number' ? number(Number(v)) : kind === 'percent' ? `${v}%` : kind === 'date' ? day(String(v)) : String(v));

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** All worked out from today's date in the office's time zone. */
function ranges(now: string): Record<string, { label: string; from: string; to: string }> {
  const [y, m] = [Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 1];
  const at = (yy: number, mm: number, dd: number) => iso(new Date(Date.UTC(yy, mm, dd)));
  return {
    month: { label: 'This month', from: at(y, m, 1), to: now }, last: { label: 'Last month', from: at(y, m - 1, 1), to: at(y, m, 0) }, quarter: { label: 'Last three months', from: at(y, m - 2, 1), to: now }, year: { label: 'This year', from: at(y, 0, 1), to: now }, before: { label: 'Last year', from: at(y - 1, 0, 1), to: at(y - 1, 11, 31) },
  };
}

export function ReportPage() {
  const { key = '' } = useParams();
  const list = useListState('');
  const v = list.values;
  const def = useReports().data?.find((r) => r.key === key);
  const presets = ranges(today());
  const own = v.range === 'own';
  const preset = presets[v.range ?? 'quarter'] ?? presets.quarter;
  const from = own ? v.from ?? preset.from : preset.from;
  const to = own ? v.to ?? preset.to : preset.to;
  const params = { from, to, branchId: v.branch, departmentId: v.department, status: v.status };
  const query = useQuery({ queryKey: ['reports', key, params], queryFn: () => api.get<Report>(`/reports/${key}`, params), placeholderData: (old, last) => (last?.queryKey[1] === key ? old : undefined), retry: false });
  const branches = useQuery({ queryKey: ['branches', 'all'], queryFn: () => api.get<PageOf<Ref>>('/branches', { pageSize: 100 }), enabled: def?.filters.includes('branch') ?? false }).data?.data ?? [];
  const departments = useQuery({ queryKey: ['departments', 'all'], queryFn: () => api.get<PageOf<Ref>>('/departments', { pageSize: 100 }), enabled: def?.filters.includes('department') ?? false }).data?.data ?? [];
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const get = async (kind: 'csv' | 'pdf') => {
    setBusy(kind);
    try {
      await download(`/reports/${key}/${kind}`, params);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };
  const r = query.data;
  const shown = all ? r?.rows : r?.rows.slice(0, 100);
  return (
    <Page title={def?.title ?? r?.title ?? 'Report'} description={def?.about} actions={<><Button icon={<Download />} loading={busy === 'csv'} disabled={!r} onClick={() => void get('csv')}>Excel (CSV)</Button><Button icon={<FileText />} loading={busy === 'pdf'} disabled={!r} onClick={() => void get('pdf')}>PDF</Button></>}>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {def?.filters.includes('dates') && (
          <>
            <NativeSelect aria-label="Dates" value={own ? 'own' : v.range ?? 'quarter'} onChange={(e) => list.set(e.target.value === 'own' ? { range: 'own', from, to } : { range: e.target.value, from: null, to: null })} className="w-auto">{Object.entries(presets).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}<option value="own">Choose dates</option></NativeSelect>
            {own ? <><DatePicker value={from} max={to} onChange={(d) => list.set({ from: d })} aria-label="From" className="w-40" /><span className="text-muted">to</span><DatePicker value={to} min={from} onChange={(d) => list.set({ to: d })} aria-label="To" className="w-40" /></> : <span className="mr-2 text-[13px] text-muted">{day(from)} to {day(to)}</span>}
          </>
        )}
        {def?.filters.includes('branch') && <FilterSelect label="Branch" value={v.branch} onChange={(branch) => list.set({ branch })} options={branches.map((b) => ({ value: b.id, label: b.name }))} />}
        {def?.filters.includes('department') && <FilterSelect label="Department" value={v.department} onChange={(department) => list.set({ department })} options={departments.map((b) => ({ value: b.id, label: b.name }))} />}
        {!!def?.statuses.length && <FilterSelect label="Status" value={v.status} onChange={(status) => list.set({ status })} options={def.statuses} />}
      </div>
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : !r ? <div className="space-y-5" role="status" aria-label="Loading"><Skeleton className="h-20 rounded-lg" /><div className="grid gap-5 xl:grid-cols-2"><Skeleton className="h-72 rounded-lg" /><Skeleton className="h-72 rounded-lg" /></div></div> : (
        <div className={cn('space-y-5', query.isPlaceholderData && 'opacity-60')}>
          <FigureStrip items={r.figures.map((f) => ({ label: f.label, value: show(f.value, f.kind) }))} />
          {r.note && <p className="text-[13px] text-muted">{r.note}</p>}
          <div className={cn('grid items-start gap-5', r.charts.length > 1 && 'xl:grid-cols-2')}>{r.charts.map((c) => <Panel key={c.title} title={c.title}><Chart {...c} points={c.kind === 'line' ? c.points.map((p) => ({ ...p, name: day(p.name).replace(/ \d{4}$/, '') })) : c.points} /></Panel>)}</div>
          <Panel title="Full list" description={plural(r.rows.length, 'row', 'rows')} flush>
            {r.rows.length === 0 ? <EmptyState title="Nothing for these choices" body="Try a longer time, or clear a filter." /> : (
              <>
                <div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-b border-line bg-sunken text-left text-[13px] text-muted">{r.columns.map((c) => <th key={c.label} className={cn('px-4 py-2.5 font-medium whitespace-nowrap', ['money', 'number', 'percent'].includes(c.kind) && 'text-right')}>{c.label}</th>)}</tr></thead><tbody>{shown!.map((row, i) => <tr key={i} className="border-b border-line last:border-0">{row.map((x, j) => <td key={j} className={cn('px-4 py-2.5', (j === 0 || r.columns[j].kind === 'date') && 'whitespace-nowrap', ['money', 'number', 'percent'].includes(r.columns[j].kind) && 'text-right')}>{show(x, r.columns[j].kind)}</td>)}</tr>)}</tbody></table></div>
                {!all && r.rows.length > 100 && <div className="border-t border-line p-3 text-center"><Button variant="ghost" onClick={() => setAll(true)}>Show all {number(r.rows.length)} rows</Button></div>}
              </>
            )}
          </Panel>
        </div>
      )}
    </Page>
  );
}
