import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { EmptyState, ErrorState } from '@kore/ui/components/feedback/states';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge } from '@kore/ui/components/ui/display';
import { api } from '@kore/ui/services/api';
import { ago, dayTime } from '@kore/ui/utils/format';
import { useCan } from '@/app/session';
import { DeviceStateBadge, PRINT_STATE, Simulated } from '@/labels';
import { Table } from '@/table';
import type { PrintJob } from '@/types';

export function PrintingPage() {
  const can = useCan();
  const client = useQueryClient();
  const [cancel, setCancel] = useState<PrintJob | null>(null);
  const { data, error, refetch } = useQuery({ queryKey: ['printing'], queryFn: () => api.get<PrintJob[]>('/print-jobs') });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return (
    <Page title="Printing" description="ID cards sent here from Korè Enterprise. Cards already in this list still print if the internet goes down.">
      <Table
        head={['Card', 'Printer', 'Received', 'Status', '']} rows={data} empty={<EmptyState title="Nothing to print" body="Cards sent to this office’s printer show up here." />}
        row={(j) => (
          <tr key={j.id}>
            <td className="font-medium">{j.title}{j.copies > 1 && <span className="font-normal text-muted">, {j.copies} copies</span>}</td>
            <td><span className="flex flex-wrap items-center gap-2">{j.printer?.name ?? 'Not connected'} {j.printer && <DeviceStateBadge state={j.printer.state} />} {j.printer?.simulated && <Simulated />}</span></td>
            <td title={dayTime(j.at)} className="whitespace-nowrap">{ago(j.at)}</td>
            <td><Badge tone={PRINT_STATE[j.state].tone}>{PRINT_STATE[j.state].label}</Badge>{j.detail && <span className="mt-1 block text-[13px] text-muted">{j.detail}</span>}</td>
            <td className="text-right">{j.state === 'WAITING' && can('local.cards') && <Button size="sm" onClick={() => setCancel(j)}>Cancel</Button>}</td>
          </tr>
        )}
      />
      <ConfirmDialog open={!!cancel} onOpenChange={() => setCancel(null)} title="Don’t print this card?" body={`${cancel?.title ?? ''} hasn’t started, so no card is wasted. It can be sent again from Korè Enterprise.`} confirmLabel="Cancel printing" danger success="Printing cancelled" onConfirm={() => api.post(`/print-jobs/${cancel!.id}/cancel`).then(() => client.invalidateQueries({ queryKey: ['printing'] }))} />
    </Page>
  );
}
