import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { z } from 'zod';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel, Skeleton } from '@kore/ui/components/ui/display';
import { requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { day } from '@kore/ui/utils/format';
import { useCan } from '@/hooks/use-session';
import type { Page as PageOf } from '@/types/api';
import { LeaveForm } from './request-form';
import { type Balances, days, LEAVE_STATUS, type LeaveRequest, span } from './types';

const adjustSchema = z.object({ typeId: z.string().min(1, 'Choose one.'), days: z.string().regex(/^-?\d+([.,]5|[.,]0)?$/, 'Enter whole or half days, such as 2 or -0.5.').refine((v) => Number(v.replace(',', '.')) !== 0, 'Enter a number other than 0.'), reason: requiredText(300).min(3, 'Say a little more.') });

function AdjustForm({ employeeId, name, b, onClose, onSaved }: { employeeId: string; name: string; b: Balances; onClose: () => void; onSaved: () => void }) {
  const form = useForm({ resolver: zodResolver(adjustSchema), defaultValues: { typeId: '', days: '', reason: '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title={`Change ${name}’s balance for ${b.year}`} description="For days owed from before this system, or days given as thanks. It stays on record." saveLabel="Save change" success="Balance changed" onSave={async (v) => { await api.post(`/leave/employees/${employeeId}/adjustments`, { typeId: v.typeId, year: b.year, days: Number(v.days.replace(',', '.')), reason: v.reason }); onSaved(); }}>
      <SelectField control={form.control} name="typeId" label="Kind of leave" placeholder="Choose" options={b.types.filter((t) => t.balance).map((t) => ({ value: t.id, label: t.name }))} required className="half" />
      <TextField control={form.control} name="days" label="Days to add" hint="Use a minus sign to take days away." inputMode="text" required className="half" />
      <TextAreaField control={form.control} name="reason" label="Reason" rows={3} maxLength={300} required />
    </FormDrawer>
  );
}

/** What someone has left this year, how it was worked out, and their recent requests. */
export function LeaveBalances({ employeeId, name, own, working, hideRequests }: { employeeId: string; name: string; own: boolean; working: boolean; hideRequests?: boolean }) {
  const can = useCan();
  const client = useQueryClient();
  const [year, setYear] = useState(new Date().getFullYear());
  const [open, setOpen] = useState<'ask' | 'adjust' | null>(null);
  const { data: b, error, refetch } = useQuery({ queryKey: ['leave', 'balances', employeeId, year], queryFn: () => api.get<Balances>(`/leave/employees/${employeeId}/balances`, { year }) });
  const requests = useQuery({ queryKey: ['leave', 'list', 'of', employeeId], queryFn: () => api.get<PageOf<LeaveRequest>>('/leave', { employeeId, pageSize: 25 }), enabled: !hideRequests }).data?.data;
  const refresh = () => void client.invalidateQueries({ queryKey: ['leave'] });
  const quiet = (n: number) => (n ? String(n) : <span className="text-muted">0</span>);
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return (
    <div className="space-y-5">
      <Panel
        flush title={`${own ? 'Your' : 'Leave'} balances for ${year}`}
        action={
          <span className="flex gap-1.5">
            <Button size="icon-sm" aria-label="Year before" icon={<ChevronLeft />} onClick={() => setYear(year - 1)} /><Button size="icon-sm" aria-label="Year after" icon={<ChevronRight />} disabled={year > new Date().getFullYear()} onClick={() => setYear(year + 1)} />
            {can('leave.manage') && !own && b && <Button size="sm" onClick={() => setOpen('adjust')}>Change a balance</Button>}
            {!hideRequests && can('leave.request') && working && <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setOpen('ask')}>Ask for leave</Button>}
          </span>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-160 text-left [&_td]:border-t [&_td]:border-line [&_td]:px-4 [&_td]:py-2.5 [&_th]:px-4 [&_th]:py-2.5 [&_th]:text-[13px] [&_th]:font-medium [&_th]:text-ink-soft">
            <thead><tr><th>Leave</th>{['This year', 'Carried over', 'Changed by hand', 'Taken or booked', 'Waiting', 'Left'].map((h) => <th key={h} className="text-right">{h}</th>)}</tr></thead>
            <tbody className="tabular-nums">
              {!b && [1, 2, 3].map((i) => <tr key={i}><td colSpan={7}><Skeleton className="h-5" /></td></tr>)}
              {b?.types.map((t) => (
                <tr key={t.id}>
                  <td className="font-medium">{t.name}{!t.paid && <span className="font-normal text-muted"> (unpaid)</span>}</td>
                  {t.balance ? <><td className="text-right">{t.balance.allowance}</td><td className="text-right">{quiet(t.balance.carriedOver)}</td><td className="text-right">{quiet(t.balance.adjusted)}</td></> : <td colSpan={3} className="text-right text-muted">No limit</td>}
                  <td className="text-right">{quiet(t.used)}</td><td className="text-right">{quiet(t.pending)}</td>
                  <td className="text-right font-medium">{t.balance ? t.balance.left : <span className="font-normal text-muted">No limit</span>}</td>
                </tr>
              ))}
              {b && !b.types.length && <tr><td colSpan={7}><EmptyState title="No kinds of leave yet" body="HR adds them under Leave types and holidays." /></td></tr>}
            </tbody>
          </table>
        </div>
        {!!b?.changes.length && <ul className="border-t border-line px-4 py-3 text-[13px] text-ink-soft">{b.changes.map((c) => <li key={c.id}>{c.byName} {c.days > 0 ? 'added' : 'took away'} {days(Math.abs(c.days))} of {c.type.toLowerCase()} on {day(c.createdAt)}: {c.reason}</li>)}</ul>}
      </Panel>
      {!hideRequests && (
        <Panel title="Requests" flush>
          {requests?.length ? (
            <ul className="divide-y divide-line">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5">
                  <span className="w-44 font-medium">{r.type.name}</span><span className="w-52">{span(r.from, r.to)}</span><span className="w-20 text-ink-soft">{days(r.days)}</span><Badge tone={LEAVE_STATUS[r.status].tone}>{LEAVE_STATUS[r.status].label}</Badge>
                  <Link className="ml-auto text-brand hover:underline" to={`/leave?search=${encodeURIComponent(r.employee.staffNumber)}`}>Open</Link>
                </li>
              ))}
            </ul>
          ) : requests ? <EmptyState title="No requests yet" /> : <Skeleton className="m-4 h-16" />}
        </Panel>
      )}
      <LeaveForm key={String(open)} open={open === 'ask'} onClose={() => setOpen(null)} onSaved={refresh} person={{ id: employeeId, name }} />
      {open === 'adjust' && b && <AdjustForm employeeId={employeeId} name={name} b={b} onClose={() => setOpen(null)} onSaved={refresh} />}
    </div>
  );
}
