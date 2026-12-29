import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Copy, Printer } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@kore/ui/components/ui/menu';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { cn } from '@kore/ui/lib/cn';
import { requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ago, day, dayTime, money } from '@kore/ui/utils/format';
import { ApprovalTrail } from '@/components/shared/approval-trail';
import { Attachments } from '@/components/shared/attachments';
import { PanelView, RecordView } from '@/components/shared/record-view';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan } from '@/hooks/use-session';
import { AssessmentForm, FeedbackForm, HireForm, InterviewForm, OfferForm } from './forms';
import { APPLICATION_STATUS, type ApplicationRecord, type Interview, type Offer, OFFER_STATUS } from './types';

interface Letter { title: string; organisation: string; address: string | null; text: string }

/** The offer letter as text. It is copied into a message or printed, because the app sends no email. */
function LetterDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const query = useQuery({ queryKey: ['offers', id, 'letter'], queryFn: () => api.get<Letter>(`/offers/${id}/letter`) });
  const l = query.data;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(l!.text);
      toast.success('Letter copied');
    } catch {
      toast.error('Your browser blocked copying. Select the text and press Ctrl+C.');
    }
  };
  const print = () => {
    const w = window.open('', '_blank', 'width=820,height=900');
    if (!w) return toast.error('Your browser blocked the print window. Allow pop-ups for this site.');
    const d = w.document;
    d.title = l!.title;
    d.body.style.cssText = 'font:15px/1.6 Georgia,serif;max-width:640px;margin:48px auto;color:#191d31';
    const add = (tag: string, text: string, css: string) => { const el = d.createElement(tag); el.textContent = text; el.style.cssText = css; d.body.append(el); };
    add('strong', l!.organisation, 'display:block;font-size:20px');
    if (l!.address) add('div', l!.address, 'color:#706b63');
    add('div', l!.text, 'white-space:pre-line;margin-top:32px');
    w.focus();
    w.print();
  };
  return (
    <Dialog open onOpenChange={onClose} title="Offer letter" description="Copy it into an email or WhatsApp, or print it. Then mark the offer as sent." className="max-w-2xl" footer={l && <><Button icon={<Printer />} onClick={print}>Print</Button><Button variant="primary" icon={<Copy />} onClick={() => void copy()}>Copy text</Button></>}>
      <PanelView query={query}>{(x) => <div className="whitespace-pre-line leading-relaxed select-text">{x.text}</div>}</PanelView>
    </Dialog>
  );
}

const NEXT = {
  SENT: { label: 'Mark as sent', title: 'Did you send the letter?', body: 'This records that they have the offer.', success: 'Marked as sent' },
  ACCEPTED: { label: 'They accepted', title: 'Did they accept?', body: 'You can hire them once this is recorded.', success: 'Offer accepted' },
  DECLINED: { label: 'They declined', title: 'Did they decline?', body: 'You can make another offer afterwards.', success: 'Offer declined' },
  CANCELLED: { label: 'Cancel offer', title: 'Cancel this offer?', body: 'It can’t be brought back, but you can make a new one.', success: 'Offer cancelled' },
};
const OPTIONS: Record<string, (keyof typeof NEXT)[]> = { WAITING: ['CANCELLED'], APPROVED: ['SENT', 'CANCELLED'], SENT: ['ACCEPTED', 'DECLINED', 'CANCELLED'] };

function Offers({ a, onOffer, manage }: { a: ApplicationRecord; onOffer: () => void; manage: boolean }) {
  const refresh = useRefresh();
  const [letter, setLetter] = useState<string | null>(null);
  const [move, setMove] = useState<{ offer: Offer; to: keyof typeof NEXT } | null>(null);
  const offers = a.offers ?? [];
  const live = offers.some((o) => ['WAITING', 'APPROVED', 'SENT', 'ACCEPTED'].includes(o.status));
  return (
    <Panel title="Job offer" action={manage && a.status === 'ACTIVE' && !live && <Button size="sm" onClick={onOffer}>Make an offer</Button>} flush>
      {offers.length === 0 ? <p className="px-4 py-3 text-muted">No offer yet.</p> : (
        <ul className="divide-y divide-line">
          {offers.map((o) => (
            <li key={o.id} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3"><span className="font-medium">{money(o.salary)} a month</span><Badge tone={OFFER_STATUS[o.status].tone}>{OFFER_STATUS[o.status].label}</Badge></div>
              <p className="text-[13px] text-muted">Starts {day(o.startDate)}. Answer needed by {day(o.replyBy)}. Made by {o.byName}.</p>
              {o.terms && <p className="mt-1 whitespace-pre-line text-ink-soft">{o.terms}</p>}
              {manage && a.status === 'ACTIVE' && (OPTIONS[o.status] || o.status === 'ACCEPTED') && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {o.status !== 'WAITING' && <Button size="sm" onClick={() => setLetter(o.id)}>Offer letter</Button>}
                  {OPTIONS[o.status]?.map((to) => <Button key={to} size="sm" variant={to === 'CANCELLED' ? 'ghost' : 'secondary'} onClick={() => setMove({ offer: o, to })}>{NEXT[to].label}</Button>)}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {letter && <LetterDialog id={letter} onClose={() => setLetter(null)} />}
      {move && <ConfirmDialog open onOpenChange={() => setMove(null)} title={NEXT[move.to].title} body={NEXT[move.to].body} confirmLabel={NEXT[move.to].label} danger={move.to === 'CANCELLED'} success={NEXT[move.to].success} onConfirm={() => api.post(`/offers/${move.offer.id}/status`, { to: move.to }).then(refresh)} />}
    </Panel>
  );
}

function Interviews({ a, onPlan, manage }: { a: ApplicationRecord; onPlan: () => void; manage: boolean }) {
  const refresh = useRefresh();
  const [answering, setAnswering] = useState<Interview | null>(null);
  const [cancelling, setCancelling] = useState<Interview | null>(null);
  return (
    <Panel title="Interviews" action={manage && a.status === 'ACTIVE' && <Button size="sm" onClick={onPlan}>Plan an interview</Button>} flush>
      {a.interviews.length === 0 ? <p className="px-4 py-3 text-muted">None planned.</p> : (
        <ul className="divide-y divide-line">
          {a.interviews.map((i) => (
            <li key={i.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{i.title}</p>
                  <p className="text-[13px] text-muted">{dayTime(i.at)}, {i.minutes} minutes, {i.place}</p>
                </div>
                {i.status === 'CANCELLED' ? <Badge tone="neutral">Cancelled</Badge> : (
                  <span className="flex gap-2">
                    {manage && i.status === 'PLANNED' && <Button size="sm" variant="ghost" onClick={() => setCancelling(i)}>Cancel</Button>}
                    {i.needsMe && <Button size="sm" variant="primary" onClick={() => setAnswering(i)}>Give feedback</Button>}
                  </span>
                )}
              </div>
              {i.status !== 'CANCELLED' && (
                <ul className="mt-2 space-y-2">
                  {i.panel.map((p) => (
                    <li key={p.id} className="border-l-2 border-line pl-3">
                      <p>{p.name}<span className="ml-2 text-[13px] text-muted">{p.score ? `${p.score} out of 5, ${p.hire ? 'would hire' : 'would not hire'}` : p.given ? 'Feedback given' : 'No feedback yet'}</span></p>
                      {p.strengths && <p className="text-ink-soft">{p.strengths}</p>}
                      {p.concerns && <p className="text-ink-soft"><span className="text-muted">Concerns: </span>{p.concerns}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {answering && <FeedbackForm id={answering.id} name={a.applicant.firstName} open onClose={() => setAnswering(null)} />}
      <ConfirmDialog open={!!cancelling} onOpenChange={() => setCancelling(null)} title={`Cancel “${cancelling?.title}”?`} body="The interviewers get a notification. Tell the applicant yourself." confirmLabel="Cancel interview" danger success="Interview cancelled" onConfirm={() => api.post(`/interviews/${cancelling!.id}/cancel`).then(refresh)} />
    </Panel>
  );
}

const message = z.object({ subject: requiredText(200), message: requiredText(5000) });
function MessageForm({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({ resolver: zodResolver(message), defaultValues: { subject: '', message: '' } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title="Record a message" description="Nothing is sent from here. Paste what you wrote to them, so everyone can see it later." saveLabel="Save message" success="Message saved" onSave={(x) => api.post(`/applications/${id}/messages`, x).then(refresh)}>
      <TextField control={form.control} name="subject" label="About" required />
      <TextAreaField control={form.control} name="message" label="What you wrote" rows={8} required />
    </FormDrawer>
  );
}

type Open = 'interview' | 'test' | 'offer' | 'hire' | 'message' | 'note' | 'REJECTED' | 'WITHDRAWN';

export function ApplicantPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const go = useNavigate();
  const refresh = useRefresh();
  const [open, setOpen] = useState<Open | null>(null);
  const [stage, setStage] = useState<{ id: string; name: string } | null>(null);
  const query = useQuery({ queryKey: ['applications', id], queryFn: () => api.get<ApplicationRecord>(`/applications/${id}`) });
  const manage = can('recruitment.manage');
  const close = () => setOpen(null);
  return (
    <RecordView query={query}>
      {(a) => {
        const name = `${a.applicant.firstName} ${a.applicant.lastName}`;
        const active = a.status === 'ACTIVE';
        const at = a.stages.findIndex((s) => s.id === a.stage.id);
        const accepted = a.offers?.some((o) => o.status === 'ACCEPTED');
        return (
          <Page
            title={name} description={<>For {can('recruitment.view') ? <Link className="text-brand hover:underline" to={`/recruitment/vacancies/${a.vacancy.id}`}>{a.vacancy.title}</Link> : a.vacancy.title}, applied {ago(a.createdAt)}</>} meta={<Badge tone={APPLICATION_STATUS[a.status].tone}>{APPLICATION_STATUS[a.status].label}</Badge>}
            actions={
              <>
                {a.employeeId && can('employees.view') && <Link className={buttonStyles()} to={`/people/${a.employeeId}`}>Open employee record</Link>}
                {manage && active && (
                  <Menu>
                    <MenuTrigger asChild><Button>More <ChevronDown /></Button></MenuTrigger>
                    <MenuContent>
                      <MenuItem onSelect={() => setOpen('note')}>Add a note</MenuItem>
                      <MenuItem onSelect={() => setOpen('message')}>Record a message</MenuItem>
                      <MenuItem onSelect={() => setOpen('test')}>Record a test result</MenuItem>
                      <MenuItem onSelect={() => setOpen('WITHDRAWN')}>They withdrew</MenuItem>
                      <MenuItem danger onSelect={() => setOpen('REJECTED')}>Turn down</MenuItem>
                    </MenuContent>
                  </Menu>
                )}
                {active && accepted && can('employees.create') && <Button variant="primary" onClick={() => setOpen('hire')}>Hire</Button>}
              </>
            }
          >
            <div className="space-y-5">
              {a.closedReason && <p className="rounded-md bg-ink/6 px-4 py-3 text-ink-soft">{a.closedReason}</p>}
              <ol className="flex overflow-x-auto rounded-lg border border-line bg-surface" aria-label="Hiring steps">
                {a.stages.map((s, i) => {
                  const text = <><span className="block text-[13px] text-muted">Step {i + 1}</span><span className="block font-medium whitespace-nowrap">{s.name}</span></>;
                  const style = cn('block w-full border-b-2 px-4 py-2.5 text-left', i < at ? 'border-brand/35' : i === at ? 'border-brand bg-brand-wash' : 'border-transparent');
                  return <li key={s.id} aria-current={i === at ? 'step' : undefined} className="min-w-28 flex-1 border-l border-line first:border-l-0">{manage && active && i !== at && s.kind !== 'HIRED' ? <button type="button" title={`Move to ${s.name}`} onClick={() => setStage(s)} className={cn(style, 'hover:bg-sunken')}>{text}</button> : <span className={style}>{text}</span>}</li>;
                })}
              </ol>
              <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
                <div className="space-y-5">
                  <Panel title="About them">
                    <DetailList items={[['Email', <a key="e" className="text-brand hover:underline" href={`mailto:${a.applicant.email}`}>{a.applicant.email}</a>], ['Phone', a.phone], ['City', a.applicant.city], ['Came from', a.applicant.source], ...(a.expectedSalary ? [['Pay they hope for', `${money(a.expectedSalary)} a month`] as [string, string]] : [])]} />
                    {a.summary && <p className="mt-4 max-w-prose whitespace-pre-line text-ink-soft">{a.summary}</p>}
                    {a.others.length > 0 && <p className="mt-4 text-[13px] text-muted">Also applied for {a.others.map((o, i) => <span key={o.id}>{i > 0 && ', '}<Link className="text-brand hover:underline" to={`/recruitment/applicants/${o.id}`}>{o.vacancy.title}</Link></span>)}.</p>}
                  </Panel>
                  <Interviews a={a} manage={manage} onPlan={() => setOpen('interview')} />
                  {a.assessments.length > 0 && (
                    <Panel title="Test results" flush>
                      <ul className="divide-y divide-line">{a.assessments.map((t) => <li key={t.id} className="flex justify-between gap-4 px-4 py-3"><div><p className="font-medium">{t.name}</p>{t.note && <p className="text-ink-soft">{t.note}</p>}<p className="text-[13px] text-muted">{t.byName}, {ago(t.createdAt)}</p></div><span className="font-medium whitespace-nowrap tabular-nums">{t.score} of {t.outOf}</span></li>)}</ul>
                    </Panel>
                  )}
                  <Panel title="History" flush>
                    <ol className="divide-y divide-line">{a.events.map((e) => <li key={e.id} className="px-4 py-3"><p>{e.text}</p>{e.detail && <p className="mt-0.5 whitespace-pre-line text-ink-soft">{e.detail}</p>}<p className="text-[13px] text-muted">{e.byName}, {ago(e.createdAt)}</p></li>)}</ol>
                  </Panel>
                </div>
                <div className="space-y-5">
                  <Attachments subject="application" subjectId={id} title="CV and files" hint="No CV yet." />
                  {a.offers && <Offers a={a} manage={manage} onOffer={() => setOpen('offer')} />}
                  {a.offerApprovals && <ApprovalTrail approvals={a.offerApprovals} title="Offer approval" />}
                </div>
              </div>
            </div>
            {open === 'interview' && <InterviewForm application={a} open onClose={close} />}
            {open === 'test' && <AssessmentForm id={id} open onClose={close} />}
            {open === 'offer' && <OfferForm application={a} open onClose={close} />}
            {open === 'message' && <MessageForm id={id} open onClose={close} />}
            {open === 'hire' && <HireForm application={a} open onClose={close} onHired={(e) => void go(can('employees.update') ? `/people/${e}?link=1` : `/people/${e}`)} />}
            <ConfirmDialog open={open === 'note'} onOpenChange={close} title="Add a note" body="Everyone hiring for this vacancy can read it." reasonLabel="Note" confirmLabel="Add note" success="Note added" onConfirm={(text) => api.post(`/applications/${id}/notes`, { text }).then(refresh)} />
            <ConfirmDialog open={open === 'REJECTED' || open === 'WITHDRAWN'} onOpenChange={close} title={open === 'REJECTED' ? `Turn ${a.applicant.firstName} down?` : `Did ${a.applicant.firstName} withdraw?`} body="Planned interviews and open offers are cancelled. Nothing is sent to them." reasonLabel="Reason" confirmLabel={open === 'REJECTED' ? 'Turn down' : 'Record it'} danger={open === 'REJECTED'} success="Application closed" onConfirm={(reason) => api.post(`/applications/${id}/close`, { outcome: open, reason }).then(refresh)} />
            {stage && <ConfirmDialog open onOpenChange={() => setStage(null)} title={`Move ${a.applicant.firstName} to ${stage.name}?`} body="The move is added to their history." confirmLabel="Move" success={`Moved to ${stage.name}`} onConfirm={() => api.post(`/applications/${id}/move`, { stageId: stage.id, note: null }).then(refresh)} />}
          </Page>
        );
      }}
    </RecordView>
  );
}
