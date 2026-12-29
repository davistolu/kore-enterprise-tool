import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DateField, PickerField, SelectField, SwitchField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import type { Option } from '@kore/ui/components/ui/picker';
import { amount, chosenDay, email, optionalAmount, optionalDay, optionalPick, optionalText, quantity, requiredPick, requiredText, toNumber, wholeNumber } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ManyField } from '@/components/shared/people-field';
import { EMPLOYMENT_TYPES } from '@/features/people/types';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { idOf, labels, optionOf, textOrNull, today } from '@/lib/values';
import { employeeSource, recordSource } from '@/services/record-sources';
import { type ApplicationRecord, SOURCES, type Stage, type VacancyRecord } from './types';

interface Drawer { open: boolean; onClose: () => void }

const vacancy = z.object({ title: requiredText(), branch: requiredPick, department: requiredPick, position: optionalPick, employmentType: z.string(), openings: wholeNumber(1, 500), closesOn: optionalDay, salaryFrom: optionalAmount, salaryTo: optionalAmount, description: requiredText(8000), requirements: optionalText(8000) })
  .refine((v) => !v.salaryFrom || !v.salaryTo || Number(v.salaryTo) >= Number(v.salaryFrom), { path: ['salaryTo'], message: 'Must be the same or more.' });

export function VacancyForm({ record: v, open, onClose, onAdded }: Drawer & { record: VacancyRecord | null; onAdded?: (id: string) => void }) {
  const refresh = useRefresh();
  const pay = useCan()('recruitment.pay');
  const form = useForm({
    resolver: zodResolver(vacancy),
    defaultValues: { title: v?.title ?? '', branch: optionOf(v?.branch), department: optionOf(v?.department), position: v?.position ? { id: v.position.id, name: v.position.title } : null as Option | null, employmentType: v?.employmentType ?? 'FULL_TIME', openings: String(v?.openings ?? 1), closesOn: v?.closesOn ?? '', salaryFrom: v?.salaryFrom ? String(v.salaryFrom) : '', salaryTo: v?.salaryTo ? String(v.salaryTo) : '', description: v?.description ?? '', requirements: v?.requirements ?? '' },
  });
  const department = useWatch({ control: form.control, name: 'department' });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={v ? 'Edit vacancy' : 'Add a vacancy'} description={v ? undefined : 'It’s saved as a draft. Send it for approval when it’s ready.'} saveLabel="Save vacancy" success="Vacancy saved" fieldNames={{ branchId: 'branch', departmentId: 'department', positionId: 'position' }}
      onSave={async (x) => {
        const body = { title: x.title, branchId: idOf(x.branch), departmentId: idOf(x.department), positionId: idOf(x.position), employmentType: x.employmentType, openings: Number(x.openings), closesOn: x.closesOn || null, description: x.description, requirements: textOrNull(x.requirements), ...(pay && { salaryFrom: toNumber(x.salaryFrom), salaryTo: toNumber(x.salaryTo) }) };
        if (v) await api.patch(`/vacancies/${v.id}`, body);
        else onAdded?.((await api.post<{ id: string }>('/vacancies', body)).id);
        refresh();
      }}
    >
      <TextField control={form.control} name="title" label="Job title" required />
      <PickerField control={form.control} name="department" label="Department" source={recordSource('departments')} required className="half" />
      <PickerField control={form.control} name="branch" label="Branch" source={recordSource('branches')} required className="half" />
      <PickerField control={form.control} name="position" label="Job position" source={recordSource('positions', department ? { departmentId: department.id } : {})} noneLabel="Not set" className="half" />
      <SelectField control={form.control} name="employmentType" label="Employment" options={labels(EMPLOYMENT_TYPES)} className="half" />
      <TextField control={form.control} name="openings" label="People needed" inputMode="numeric" required className="half" />
      <DateField control={form.control} name="closesOn" label="Applications close" min={today()} className="half" />
      {pay && <><TextField control={form.control} name="salaryFrom" label="Lowest monthly pay (₦)" inputMode="decimal" className="half" /><TextField control={form.control} name="salaryTo" label="Highest monthly pay (₦)" inputMode="decimal" className="half" /></>}
      <TextAreaField control={form.control} name="description" label="What the job involves" rows={6} required />
      <TextAreaField control={form.control} name="requirements" label="What the person needs" rows={4} />
    </FormDrawer>
  );
}

const applicant = z.object({ vacancy: requiredPick, firstName: requiredText(80), lastName: requiredText(80), email, phone: optionalText(30), city: optionalText(80), source: z.string(), summary: optionalText(2000), expectedSalary: optionalAmount });
export function ApplicantForm({ open, onClose, vacancy: v, onAdded }: Drawer & { vacancy?: Option; onAdded: (id: string) => void }) {
  const refresh = useRefresh();
  const pay = useCan()('recruitment.pay');
  const form = useForm({ resolver: zodResolver(applicant), defaultValues: { vacancy: v ?? null as Option | null, firstName: '', lastName: '', email: '', phone: '', city: '', source: '', summary: '', expectedSalary: '' } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title="Add an applicant" description="Attach their CV on the next page." saveLabel="Add applicant" success="Applicant added" fieldNames={{ vacancyId: 'vacancy' }}
      onSave={async (x) => {
        const { id } = await api.post<{ id: string }>('/applications', { vacancyId: idOf(x.vacancy), firstName: x.firstName, lastName: x.lastName, email: x.email, phone: textOrNull(x.phone), city: textOrNull(x.city), source: x.source || null, summary: textOrNull(x.summary), ...(pay && { expectedSalary: toNumber(x.expectedSalary) }) });
        refresh();
        onAdded(id);
      }}
    >
      {!v && <PickerField control={form.control} name="vacancy" label="Vacancy" source={recordSource('vacancies', { status: 'OPEN' })} placeholder="Choose an open vacancy" required />}
      <TextField control={form.control} name="firstName" label="First name" required className="half" />
      <TextField control={form.control} name="lastName" label="Last name" required className="half" />
      <TextField control={form.control} name="email" label="Email" type="email" required className="half" />
      <TextField control={form.control} name="phone" label="Phone" type="tel" className="half" />
      <TextField control={form.control} name="city" label="City" className="half" />
      <SelectField control={form.control} name="source" label="How they found us" placeholder="Not known" options={SOURCES.map((s) => ({ value: s, label: s }))} className="half" />
      {pay && <TextField control={form.control} name="expectedSalary" label="Pay they hope for each month (₦)" inputMode="decimal" />}
      <TextAreaField control={form.control} name="summary" label="Summary" hint="Experience and qualifications in a few lines." rows={4} />
    </FormDrawer>
  );
}

const plan = z.object({ title: requiredText(), day: chosenDay, time: z.string().min(1, 'Choose a time.'), minutes: wholeNumber(10, 480), place: requiredText(250), panel: z.array(z.object({ id: z.string(), name: z.string() })).min(1, 'Choose who will interview them.') });
export function InterviewForm({ application: a, open, onClose }: Drawer & { application: ApplicationRecord }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(plan), defaultValues: { title: a.interviews.length ? 'Second interview' : 'First interview', day: '', time: '10:00', minutes: '45', place: '', panel: [] as Option[] } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={`Interview ${a.applicant.firstName}`} description="The interviewers get a notification. Tell the applicant yourself." saveLabel="Plan interview" success="Interview planned" fieldNames={{ at: 'time' }}
      onSave={(x) => api.post(`/applications/${a.id}/interviews`, { title: x.title, at: new Date(`${x.day}T${x.time}`).toISOString(), minutes: Number(x.minutes), place: x.place, panel: x.panel.map((p) => p.id) }).then(refresh)}
    >
      <TextField control={form.control} name="title" label="Name" required />
      <DateField control={form.control} name="day" label="Day" min={today()} required className="half" />
      <TextField control={form.control} name="time" label="Time" type="time" required className="half" />
      <TextField control={form.control} name="minutes" label="Length in minutes" inputMode="numeric" required className="half" />
      <TextField control={form.control} name="place" label="Place or video link" required className="half" />
      <ManyField control={form.control} name="panel" label="Interviewers" required />
    </FormDrawer>
  );
}

export const SCORES = [{ value: '5', label: '5, excellent' }, { value: '4', label: '4, good' }, { value: '3', label: '3, fine' }, { value: '2', label: '2, weak' }, { value: '1', label: '1, poor' }];
const opinion = z.object({ score: z.string().min(1, 'Choose a score.'), hire: z.boolean(), strengths: optionalText(2000), concerns: optionalText(2000) });
export function FeedbackForm({ id, name, open, onClose }: Drawer & { id: string; name: string }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(opinion), defaultValues: { score: '', hire: false, strengths: '', concerns: '' } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={`What did you think of ${name}?`} description="You can’t change this later. You’ll see what the others said once you send yours." saveLabel="Send" success="Feedback sent" onSave={(x) => api.post(`/interviews/${id}/feedback`, { score: Number(x.score), hire: x.hire, strengths: textOrNull(x.strengths), concerns: textOrNull(x.concerns) }).then(refresh)}>
      <SelectField control={form.control} name="score" label="Score" placeholder="Choose" options={SCORES} required />
      <SwitchField control={form.control} name="hire" label="I would hire them" />
      <TextAreaField control={form.control} name="strengths" label="What went well" />
      <TextAreaField control={form.control} name="concerns" label="Concerns" />
    </FormDrawer>
  );
}

const test = z.object({ name: requiredText(), score: quantity, outOf: quantity, note: optionalText(1000) }).refine((v) => Number(v.score) <= Number(v.outOf), { path: ['score'], message: 'Can’t be more than the total.' });
export function AssessmentForm({ id, open, onClose }: Drawer & { id: string }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(test), defaultValues: { name: '', score: '', outOf: '100', note: '' } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title="Record a test result" saveLabel="Save result" success="Result saved" onSave={(x) => api.post(`/applications/${id}/assessments`, { name: x.name, score: Number(x.score), outOf: Number(x.outOf), note: textOrNull(x.note) }).then(refresh)}>
      <TextField control={form.control} name="name" label="Test" placeholder="Driving test" required />
      <TextField control={form.control} name="score" label="Score" inputMode="decimal" required className="half" />
      <TextField control={form.control} name="outOf" label="Out of" inputMode="decimal" required className="half" />
      <TextAreaField control={form.control} name="note" label="Note" />
    </FormDrawer>
  );
}

const offer = z.object({ salary: amount, startDate: chosenDay, replyBy: chosenDay, terms: optionalText(3000) });
export function OfferForm({ application: a, open, onClose }: Drawer & { application: ApplicationRecord }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(offer), defaultValues: { salary: a.expectedSalary ? String(a.expectedSalary) : '', startDate: '', replyBy: '', terms: '' } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={`Offer ${a.applicant.firstName} the job`} description="It goes for approval first. Then you can copy or print the letter." saveLabel="Send for approval" success="Offer sent for approval" onSave={(x) => api.post(`/applications/${a.id}/offers`, { salary: Number(x.salary), startDate: x.startDate, replyBy: x.replyBy, terms: textOrNull(x.terms) }).then(refresh)}>
      <TextField control={form.control} name="salary" label="Basic pay each month (₦)" inputMode="decimal" required />
      <DateField control={form.control} name="startDate" label="First day" min={today()} required className="half" />
      <DateField control={form.control} name="replyBy" label="Answer needed by" min={today()} required className="half" />
      <TextAreaField control={form.control} name="terms" label="Other terms" hint="Goes into the letter as its own paragraph." rows={4} />
    </FormDrawer>
  );
}

const hire = z.object({ startDate: chosenDay, manager: optionalPick, shift: optionalPick });
export function HireForm({ application: a, open, onClose, onHired }: Drawer & { application: ApplicationRecord; onHired: (employeeId: string) => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(hire), defaultValues: { startDate: a.offers?.find((o) => o.status === 'ACCEPTED')?.startDate ?? '', manager: null as Option | null, shift: null as Option | null } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={`Hire ${a.applicant.firstName}`} description="This adds them as an employee with a staff number. You then get a link for them to complete their profile." saveLabel="Hire" success={`${a.applicant.firstName} is now an employee`} fieldNames={{ managerId: 'manager', shiftId: 'shift' }}
      onSave={async (x) => {
        const r = await api.post<{ employeeId: string }>(`/applications/${a.id}/hire`, { startDate: x.startDate, managerId: idOf(x.manager), shiftId: idOf(x.shift) });
        refresh();
        onHired(r.employeeId);
      }}
    >
      <DateField control={form.control} name="startDate" label="First day" required />
      <PickerField control={form.control} name="manager" label="Manager" source={employeeSource} noneLabel="Not set" />
      <PickerField control={form.control} name="shift" label="Shift" source={recordSource('shifts')} noneLabel="No fixed hours" />
    </FormDrawer>
  );
}

const KIND_WORDS = { SCREENING: 'Screening', SHORTLISTED: 'Shortlist', INTERVIEW: 'Interview', ASSESSMENT: 'Test' };
const steps = z.object({ stages: z.array(z.object({ key: z.string(), name: requiredText(40), kind: z.string() })) });
export function StagesForm({ stages, open, onClose }: Drawer & { stages: Stage[] }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(steps), defaultValues: { stages: stages.map((s) => ({ key: s.id, name: s.name, kind: s.kind })) } });
  const list = useFieldArray({ control: form.control, name: 'stages' });
  const last = list.fields.length - 2;
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title="Hiring steps" description="Every applicant moves through these in order." saveLabel="Save steps" success="Steps saved" onSave={(x) => api.put('/recruitment/stages', { stages: x.stages.map((s) => ({ id: s.key || null, name: s.name, kind: s.kind })) }).then(refresh)}>
      <ol className="space-y-2">
        {list.fields.map((f, i) => {
          const fixed = i === 0 || i >= last;
          return (
            <li key={f.id} className="flex items-start gap-2">
              <TextField control={form.control} name={`stages.${i}.name`} label={`Step ${i + 1}`} className="flex-1" />
              {fixed ? <span className="mt-8 w-36 px-3 text-[13px] text-muted">Always here</span> : <SelectField control={form.control} name={`stages.${i}.kind`} label="Kind" options={labels(KIND_WORDS)} className="w-36" />}
              <span className="mt-6 flex w-27 shrink-0">
                {!fixed && <><Button variant="ghost" size="icon" aria-label="Move up" disabled={i === 1} icon={<ArrowUp />} onClick={() => list.move(i, i - 1)} /><Button variant="ghost" size="icon" aria-label="Move down" disabled={i === last - 1} icon={<ArrowDown />} onClick={() => list.move(i, i + 1)} /><Button variant="ghost" size="icon" aria-label={`Remove step ${i + 1}`} icon={<Trash2 />} onClick={() => list.remove(i)} /></>}
              </span>
            </li>
          );
        })}
      </ol>
      {list.fields.length < 12 && <Button size="sm" icon={<Plus />} className="justify-self-start" onClick={() => list.insert(last, { key: '', name: '', kind: 'INTERVIEW' })}>Add a step</Button>}
    </FormDrawer>
  );
}
