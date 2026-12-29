import { useState } from 'react';
import { EmptyState } from '@kore/ui/components/feedback/states';
import { Button } from '@kore/ui/components/ui/button';
import { Panel } from '@kore/ui/components/ui/display';
import { fullName } from '@kore/ui/utils/format';
import { useCan } from '@/hooks/use-session';
import type { Employee } from '@/features/people/types';
import { CardDetails } from './card-panel';
import { GiveCard } from './give-card';

export function EmployeeCard({ employee: e }: { employee: Employee }) {
  const can = useCan();
  const [giving, setGiving] = useState(false);
  const card = e.cards[0];
  const allowed = can('cards.manage') && (e.status === 'ACTIVE' || e.status === 'ONBOARDING');
  return (
    <Panel title="Staff card" action={allowed && card && <Button size="sm" onClick={() => setGiving(true)}>Replace card</Button>}>
      {card ? <CardDetails id={card.id} /> : <EmptyState title="No staff card" body={e.status === 'LEFT' ? 'Their card was cancelled when they left.' : allowed ? 'Scan a card on a reader at their office to give it to them.' : 'Someone who manages staff cards can give them one.'} action={allowed && <Button variant="primary" onClick={() => setGiving(true)}>Scan a card</Button>} />}
      <GiveCard open={giving} onOpenChange={setGiving} person={{ id: e.id, name: fullName(e) }} />
    </Panel>
  );
}
