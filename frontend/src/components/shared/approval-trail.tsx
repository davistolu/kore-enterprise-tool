import { useState } from 'react';
import { Check, CircleDashed, Clock3, Minus, X } from 'lucide-react';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { Button } from '@kore/ui/components/ui/button';
import { Panel, type Tone } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { dayTime, money } from '@kore/ui/utils/format';
import { useRefresh } from '@/hooks/use-refresh';

export type StepStatus = 'COMING' | 'WAITING' | 'APPROVED' | 'REJECTED' | 'SKIPPED';
export interface Approval {
  id: string; kind: string; subjectId: string; title: string; detail: string | null; amount: number | null; link: string; requestedBy: string; status: 'WAITING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; createdAt: string; canDecide: boolean;
  steps: { id: string; label: string; status: StepStatus; decidedBy: string | null; decidedAt: string | null; note: string | null }[];
}
export const APPROVAL_STATUS: Record<Approval['status'], { label: string; tone: Tone }> = { WAITING: { label: 'Waiting', tone: 'warning' }, APPROVED: { label: 'Approved', tone: 'success' }, REJECTED: { label: 'Turned down', tone: 'danger' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' } };

export function DecideDialog({ approval, decision, onClose }: { approval: Approval; decision: 'APPROVED' | 'REJECTED'; onClose: () => void }) {
  const refresh = useRefresh();
  const yes = decision === 'APPROVED';
  return (
    <ConfirmDialog
      open onOpenChange={onClose} title={yes ? 'Approve this?' : 'Turn this down?'} confirmLabel={yes ? 'Approve' : 'Turn down'} danger={!yes} reasonLabel={yes ? undefined : 'What should they change?'} success={yes ? 'Approved' : 'Turned down'}
      body={<><span className="font-medium text-ink">{approval.title}</span>{approval.amount !== null && `, ${money(approval.amount)}`}<br />Asked for by {approval.requestedBy}.</>}
      onConfirm={(note) => api.post(`/approvals/${approval.id}/decision`, { decision, note: note || null }).then(refresh)}
    />
  );
}

const MARK: Record<StepStatus, { icon: typeof Check; style: string; text: string }> = {
  APPROVED: { icon: Check, style: 'bg-success-wash text-success', text: 'Approved' }, REJECTED: { icon: X, style: 'bg-danger-wash text-danger', text: 'Turned down' }, WAITING: { icon: Clock3, style: 'bg-warning-wash text-warning', text: 'Waiting for an answer' },
  COMING: { icon: CircleDashed, style: 'bg-ink/6 text-muted', text: 'Comes next' }, SKIPPED: { icon: Minus, style: 'bg-ink/6 text-muted', text: 'Skipped' },
};

export function Steps({ steps }: { steps: Approval['steps'] }) {
  return (
    <ol className="space-y-3">
      {steps.map((s) => {
        const m = MARK[s.status];
        return (
          <li key={s.id} className="flex gap-3">
            <span className={`grid size-6 shrink-0 place-items-center rounded-full ${m.style}`}><m.icon className="size-3.5" /></span>
            <div className="min-w-0">
              <p className="font-medium">{s.label}</p>
              <p className="text-[13px] text-muted">{s.decidedBy ? `${m.text} by ${s.decidedBy}, ${dayTime(s.decidedAt)}` : m.text}</p>
              {s.note && <p className="mt-0.5 text-ink-soft">{s.note}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Who has answered, who is next, and the buttons when it is this person's turn. */
export function ApprovalTrail({ approvals, title = 'Approval' }: { approvals: Approval[]; title?: string }) {
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED' | null>(null);
  const [now, ...before] = approvals;
  if (!now) return null;
  return (
    <Panel title={title}>
      <Steps steps={now.steps} />
      {now.canDecide && (
        <div className="mt-4 flex gap-2 border-t border-line pt-4">
          <Button variant="primary" icon={<Check />} onClick={() => setDecision('APPROVED')}>Approve</Button>
          <Button icon={<X />} onClick={() => setDecision('REJECTED')}>Turn down</Button>
        </div>
      )}
      {before.length > 0 && <details className="mt-4 border-t border-line pt-3"><summary className="cursor-pointer text-[13px] text-muted">Earlier requests ({before.length})</summary><div className="mt-3 space-y-5">{before.map((b) => <Steps key={b.id} steps={b.steps} />)}</div></details>}
      {decision && <DecideDialog approval={now} decision={decision} onClose={() => setDecision(null)} />}
    </Panel>
  );
}
