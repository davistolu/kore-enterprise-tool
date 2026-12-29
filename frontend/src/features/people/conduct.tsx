import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { DateField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel, type Tone } from '@kore/ui/components/ui/display';
import { chosenDay, optionalDay, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { day } from '@kore/ui/utils/format';
import { Attachments } from '@/components/shared/attachments';
import { RecordView } from '@/components/shared/record-view';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { labels, textOrNull, today } from '@/lib/values';

const KINDS: Record<string, { label: string; tone: Tone }> = { NOTE: { label: 'Note', tone: 'neutral' }, QUERY: { label: 'Query', tone: 'warning' }, VERBAL_WARNING: { label: 'Verbal warning', tone: 'warning' }, WRITTEN_WARNING: { label: 'Written warning', tone: 'danger' }, FINAL_WARNING: { label: 'Final warning', tone: 'danger' }, COMMENDATION: { label: 'Commendation', tone: 'success' } };
interface Conduct { id: string; kind: string; happenedOn: string; text: string; outcome: string | null; closedAt: string | null; byName: string }
interface Benefit { id: string; name: string; provider: string | null; reference: string | null; startsOn: string; endsOn: string | null; note: string | null }

const entry = z.object({ kind: z.string(), happenedOn: chosenDay, text: requiredText(5000) });
function ConductForm({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(entry), defaultValues: { kind: 'NOTE', happenedOn: today(), text: '' } });
  return (
    <FormDrawer open onClose={onClose} form={form} title="Add a conduct record" description="The employee can read it, and gets a notification." saveLabel="Add record" success="Record added" onSave={(v) => api.post(`/employees/${id}/conduct`, v).then(refresh)}>
      <SelectField control={form.control} name="kind" label="Kind" options={labels(KINDS)} className="half" />
      <DateField control={form.control} name="happenedOn" label="Date" max={today()} required className="half" />
      <TextAreaField control={form.control} name="text" label="What happened" rows={7} required />
    </FormDrawer>
  );
}

const benefit = z.object({ name: requiredText(120), provider: optionalText(120), reference: optionalText(80), startsOn: chosenDay, endsOn: optionalDay, note: optionalText(500) });
function BenefitForm({ id, record: b, onClose }: { id: string; record: Benefit | null; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(benefit), defaultValues: { name: b?.name ?? '', provider: b?.provider ?? '', reference: b?.reference ?? '', startsOn: b?.startsOn ?? '', endsOn: b?.endsOn ?? '', note: b?.note ?? '' } });
  return (
    <FormDrawer
      open onClose={onClose} form={form} title={b ? 'Edit benefit' : 'Add a benefit'} saveLabel="Save benefit" success="Benefit saved"
      onSave={(v) => {
        const body = { name: v.name, provider: textOrNull(v.provider), reference: textOrNull(v.reference), startsOn: v.startsOn, endsOn: v.endsOn || null, note: textOrNull(v.note) };
        return (b ? api.put(`/employees/${id}/benefits/${b.id}`, body) : api.post(`/employees/${id}/benefits`, body)).then(refresh);
      }}
    >
      <TextField control={form.control} name="name" label="Benefit" placeholder="Health insurance" required />
      <TextField control={form.control} name="provider" label="Provider" className="half" />
      <TextField control={form.control} name="reference" label="Member number" className="half" />
      <DateField control={form.control} name="startsOn" label="From" required className="half" />
      <DateField control={form.control} name="endsOn" label="Until" className="half" />
      <TextAreaField control={form.control} name="note" label="Note" />
    </FormDrawer>
  );
}

export function ConductAndBenefits({ id, name, own }: { id: string; name: string; own: boolean }) {
  const manage = useCan()('conduct.manage') && !own;
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['employees', id, 'conduct'], queryFn: () => api.get<{ conduct: Conduct[]; benefits: Benefit[] }>(`/employees/${id}/conduct`) });
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<Conduct | null>(null);
  const [editing, setEditing] = useState<Benefit | 'new' | null>(null);
  return (
    <RecordView query={query}>
      {(d) => (
        <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
          <Panel title="Conduct" action={manage && <Button size="sm" icon={<Plus />} onClick={() => setAdding(true)}>Add record</Button>} flush>
            {d.conduct.length === 0 ? <p className="px-4 py-3 text-muted">Nothing on record.</p> : (
              <ul className="divide-y divide-line">
                {d.conduct.map((c) => (
                  <li key={c.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><Badge tone={KINDS[c.kind].tone}>{KINDS[c.kind].label}</Badge><span className="text-[13px] text-muted">{day(c.happenedOn)}, by {c.byName}</span>{manage && !c.closedAt && <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setClosing(c)}>Close</Button>}</div>
                    <p className="mt-1.5 max-w-prose whitespace-pre-line">{c.text}</p>
                    {c.outcome && <p className="mt-1 text-ink-soft"><span className="text-muted">Outcome: </span>{c.outcome}</p>}
                    <div className="-mx-4 mt-1"><Attachments subject="conduct" subjectId={c.id} hint="No files." flush /></div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Benefits" action={manage && <Button size="sm" icon={<Plus />} onClick={() => setEditing('new')}>Add benefit</Button>} flush>
            {d.benefits.length === 0 ? <p className="px-4 py-3 text-muted">None recorded.</p> : (
              <ul className="divide-y divide-line">
                {d.benefits.map((b) => (
                  <li key={b.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div><p className="font-medium">{b.name}</p><p className="text-[13px] text-muted">{[b.provider, b.reference].filter(Boolean).join(', ')}</p><p className="text-[13px] text-muted">From {day(b.startsOn)}{b.endsOn && ` until ${day(b.endsOn)}`}</p>{b.note && <p className="mt-1 text-ink-soft">{b.note}</p>}</div>
                    {manage && <Button variant="ghost" size="icon-sm" aria-label={`Edit ${b.name}`} icon={<Pencil />} onClick={() => setEditing(b)} />}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {adding && <ConductForm id={id} onClose={() => setAdding(false)} />}
          {editing && <BenefitForm id={id} record={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
          <ConfirmDialog open={!!closing} onOpenChange={() => setClosing(null)} title="Close this record?" body={`${name} can read the outcome.`} reasonLabel="Outcome" confirmLabel="Close record" success="Record closed" onConfirm={(outcome) => api.post(`/conduct/${closing!.id}/close`, { outcome }).then(refresh)} />
        </div>
      )}
    </RecordView>
  );
}
