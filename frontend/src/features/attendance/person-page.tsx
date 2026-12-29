import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { addMonths, format, parseISO } from 'date-fns';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { officeMoment, PUNCHES } from '@kore/contracts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { z } from 'zod';
import { FigureStrip } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Badge, Skeleton } from '@kore/ui/components/ui/display';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { cn } from '@kore/ui/lib/cn';
import { requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { clockTime, duration } from '@kore/ui/utils/format';
import { useCan, useMe } from '@/hooks/use-session';
import { type Correction, CORRECTION_STATUS, DAY_STATUS, type DaySummary, type Entry, type PersonRef, PUNCH_LABEL } from './types';

interface Detail { employee: PersonRef; days: DaySummary[]; entries: Entry[]; corrections: Correction[] }

function MissingEntry({ employeeId, day, zone, open, onClose, onSaved }: { employeeId: string; day: string; zone: string; open: boolean; onClose: () => void; onSaved: () => void }) {
  const form = useForm({ resolver: zodResolver(z.object({ punch: z.enum(PUNCHES), at: z.string().regex(/^\d\d:\d\d$/, 'Choose a time.'), reason: requiredText(300) })), defaultValues: { punch: 'IN' as const, at: '', reason: '' } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title="Add a missing entry" description={`${format(parseISO(day), 'EEEE d MMMM')}. Someone else checks it before it counts.`} saveLabel="Send for checking" success="Sent for checking"
      onSave={async (v) => { await api.post('/attendance/corrections', { employeeId, workDay: day, punch: v.punch, at: officeMoment(day, v.at, zone).toISOString(), reason: v.reason }); onSaved(); }}
    >
      <SelectField control={form.control} name="punch" label="What is missing" required className="half" options={PUNCHES.map((value) => ({ value, label: PUNCH_LABEL[value] }))} />
      <TextField control={form.control} name="at" label="Time" type="time" required className="half" />
      <TextAreaField control={form.control} name="reason" label="Reason" required rows={3} placeholder="Such as: forgot my card" />
    </FormDrawer>
  );
}

function DayDrawer({ d, detail, zone, onClose, onSaved }: { d: DaySummary; detail: Detail; zone: string; onClose: () => void; onSaved: () => void }) {
  const can = useCan();
  const [adding, setAdding] = useState(false);
  const [wrong, setWrong] = useState<Entry | null>(null);
  const entries = detail.entries.filter((e) => e.workDay === d.day);
  const corrections = detail.corrections.filter((c) => c.workDay === d.day);
  const leftOut = new Map(corrections.filter((c) => c.entryId && c.status !== 'REJECTED').map((c) => [c.entryId, c.status]));
  const { id } = detail.employee;
  return (
    <>
      <Drawer open onOpenChange={onClose} title={format(parseISO(d.day), 'EEEE d MMMM yyyy')} description={detail.employee.name} footer={can('attendance.correct') && <Button onClick={() => setAdding(true)}>Add a missing entry</Button>}>
        <h3 className="mb-2 font-medium">What was recorded</h3>
        {entries.length ? (
          <ol className="divide-y divide-line rounded-md border border-line">
            {entries.map((e) => (
              <li key={e.id} className="flex items-start gap-3 px-3 py-2.5">
                <span className="w-12 font-medium tabular-nums">{clockTime(e.at, zone)}</span>
                <span className={cn('flex-1', leftOut.get(e.id) === 'APPROVED' && 'line-through decoration-muted')}>
                  {PUNCH_LABEL[e.punch]}
                  <span className="block text-[13px] text-muted">{e.method === 'CARD' ? `Card at ${e.device ?? 'a reader'}` : `Recorded by ${e.byName}: ${e.note}`}, {e.branch.name}</span>
                </span>
                {e.simulated && <Badge tone="info">Simulated</Badge>}
                {leftOut.has(e.id) ? <Badge tone="warning">{leftOut.get(e.id) === 'APPROVED' ? 'Left out' : 'Being checked'}</Badge> : can('attendance.correct') && <Button size="sm" variant="ghost" onClick={() => setWrong(e)}>This is wrong</Button>}
              </li>
            ))}
          </ol>
        ) : <p className="text-muted">Nothing was recorded on this day.</p>}
        {corrections.length > 0 && (
          <>
            <h3 className="mt-6 mb-2 font-medium">Corrections</h3>
            <ul className="divide-y divide-line rounded-md border border-line">
              {corrections.map((c) => (
                <li key={c.id} className="px-3 py-2.5">
                  <span className="flex items-start justify-between gap-3">{c.punch ? `Add “${PUNCH_LABEL[c.punch].toLowerCase()}” at ${clockTime(c.at, zone)}` : 'Leave out a wrong entry'}<Badge tone={CORRECTION_STATUS[c.status].tone}>{CORRECTION_STATUS[c.status].label}</Badge></span>
                  <span className="block text-[13px] text-muted">{c.reason}. Asked by {c.requestedBy}.{c.decidedBy && ` Checked by ${c.decidedBy}${c.decisionNote ? `: ${c.decisionNote}` : ''}.`}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-6 text-[13px] text-muted">Recorded entries are never changed or deleted. Approved corrections change the totals only.</p>
      </Drawer>
      <MissingEntry key={String(adding)} employeeId={id} day={d.day} zone={zone} open={adding} onClose={() => setAdding(false)} onSaved={onSaved} />
      <ConfirmDialog open={!!wrong} onOpenChange={() => setWrong(null)} title="Leave this entry out?" body="Someone else checks it first. The original stays on record." reasonLabel="What is wrong with it" confirmLabel="Send for checking" success="Sent for checking" onConfirm={(reason) => api.post('/attendance/corrections', { employeeId: id, workDay: d.day, entryId: wrong!.id, reason }).then(onSaved)} />
    </>
  );
}

export function PersonAttendancePage() {
  const { id = '' } = useParams();
  const zone = useMe().organisation.timezone;
  const client = useQueryClient();
  const list = useListState('');
  const [open, setOpen] = useState<string | null>(null);
  const thisMonth = format(new Date(), 'yyyy-MM');
  const month = list.values.month ?? thisMonth;
  const from = `${month}-01`;
  const last = format(addMonths(parseISO(from), 1).getTime() - 1, 'yyyy-MM-dd');
  const today = format(new Date(), 'yyyy-MM-dd');
  const to = last < today ? last : today;
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['attendance', 'person', id, month], queryFn: () => api.get<Detail>(`/attendance/employees/${id}`, { from, to }) });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const days = data?.days;
  const count = (f: (d: DaySummary) => boolean) => days?.filter(f).length;
  const sum = (k: 'workedMinutes' | 'overtimeMinutes') => days?.reduce((n, d) => n + d[k], 0) ?? 0;
  const move = (by: number) => list.set({ month: format(addMonths(parseISO(from), by), 'yyyy-MM') });
  const day = days?.find((d) => d.day === open);
  return (
    <Page
      title={data?.employee.name ?? 'Attendance'} description={data && `${data.employee.staffNumber} · ${data.employee.department.name} · ${data.employee.branch.name}`}
      actions={
        <>
          <Link to={`/people/${id}`} className={buttonStyles()}>Employee record</Link>
          <span className="flex items-center gap-1.5"><Button size="icon" aria-label="Month before" icon={<ChevronLeft />} onClick={() => move(-1)} /><span className="w-36 text-center font-medium">{format(parseISO(from), 'MMMM yyyy')}</span><Button size="icon" aria-label="Month after" icon={<ChevronRight />} disabled={month >= thisMonth} onClick={() => move(1)} /></span>
        </>
      }
    >
      <div className="space-y-5">
        <FigureStrip items={[{ label: 'Days worked', value: count((d) => !!d.firstIn), note: days && `${duration(sum('workedMinutes'))} in total` }, { label: 'Days late', value: count((d) => d.lateMinutes > 0) }, { label: 'Days absent', value: count((d) => d.status === 'ABSENT') }, { label: 'Days with overtime', value: count((d) => d.overtimeMinutes > 0), note: days && `${duration(sum('overtimeMinutes'))} in total` }, { label: 'No check-out', value: count((d) => d.status === 'NOT_CHECKED_OUT') }]} />
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full">
            <thead><tr className="border-b border-line bg-sunken text-left text-[13px] text-muted">{['Day', 'In', 'Out', 'Worked', 'Break', 'Late by', 'Left early by', 'Overtime', 'Status'].map((h) => <th key={h} className="px-4 py-2.5 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {isPending && Array.from({ length: 8 }, (_, i) => <tr key={i} className="border-b border-line">{Array.from({ length: 9 }, (_, j) => <td key={j} className="px-4 py-3.5"><Skeleton className="h-4 w-16" /></td>)}</tr>)}
              {days?.map((d) => (
                <tr key={d.day} onClick={() => setOpen(d.day)} className={cn('cursor-pointer border-b border-line last:border-0 hover:bg-sunken', d.status === 'DAY_OFF' && 'text-muted')}>
                  <td className="px-4 py-2.5 whitespace-nowrap"><button type="button" className="font-medium">{format(parseISO(d.day), 'EEE d MMM')}</button></td>
                  <td className="px-4">{clockTime(d.firstIn, zone)}</td><td className="px-4">{clockTime(d.lastOut, zone)}</td>
                  {[d.workedMinutes, d.breakMinutes, d.lateMinutes, d.earlyMinutes, d.overtimeMinutes].map((m, i) => <td key={i} className="px-4 whitespace-nowrap">{m ? duration(m) : ''}</td>)}
                  <td className="px-4"><span className="flex gap-1.5"><Badge tone={DAY_STATUS[d.status].tone}>{DAY_STATUS[d.status].label}</Badge>{d.corrected && <Badge>Corrected</Badge>}{d.simulated && <Badge tone="info">Simulated</Badge>}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {days?.length === 0 && <EmptyState title="Nothing for this month" />}
        </div>
      </div>
      {day && data && <DayDrawer d={day} detail={data} zone={zone} onClose={() => setOpen(null)} onSaved={() => void client.invalidateQueries({ queryKey: ['attendance'] })} />}
    </Page>
  );
}
