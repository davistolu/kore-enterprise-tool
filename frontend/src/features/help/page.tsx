import type { ReactNode } from 'react';
import { Page } from '@kore/ui/components/shared/page';
import { Panel } from '@kore/ui/components/ui/display';
import { useMe } from '@/hooks/use-session';

const QUESTIONS: [string, ReactNode][] = [
  ['I can’t see a page or button that a colleague can', 'What you see depends on your roles. Open My account to check them, then ask your administrator if you need more.'],
  ['How do I find something quickly?', 'Press Ctrl K (Cmd K on a Mac) and start typing a name, department or page.'],
  ['How do I show only one branch?', 'Choose a branch at the top of the page. Lists that belong to a branch will follow it until you change it back to All branches.'],
  ['Why was I signed out?', 'You are signed out after an hour without activity, when your password changes, or when an administrator ends your session.'],
  ['I archived something by mistake', 'Filter the list by Archived, open the menu at the end of the row and choose Restore.'],
];

export function HelpPage() {
  const { organisation } = useMe();
  return (
    <Page title="Help" description="Quick answers, and who to contact.">
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <Panel title="Common questions" flush>
          <dl className="divide-y divide-line">
            {QUESTIONS.map(([q, a]) => <div key={q} className="px-4 py-3.5"><dt className="font-medium">{q}</dt><dd className="mt-0.5 text-ink-soft">{a}</dd></div>)}
          </dl>
        </Panel>
        <Panel title="Contact support" className="self-start">
          {organisation.supportEmail || organisation.phone ? (
            <div className="space-y-3">
              {organisation.supportEmail && <p>Email<br /><a href={`mailto:${organisation.supportEmail}`} className="font-medium text-brand hover:underline">{organisation.supportEmail}</a></p>}
              {organisation.phone && <p>Phone<br /><a href={`tel:${organisation.phone.replace(/\s/g, '')}`} className="font-medium text-brand hover:underline">{organisation.phone}</a></p>}
            </div>
          ) : <p className="text-muted">No support contact has been added yet. Please speak to your administrator.</p>}
        </Panel>
      </div>
    </Page>
  );
}
