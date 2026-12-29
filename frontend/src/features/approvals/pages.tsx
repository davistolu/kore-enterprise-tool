import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { PickerField, SelectField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel } from '@kore/ui/components/ui/display';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { optionalAmount, optionalPick, requiredText, toNumber } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ago, money } from '@kore/ui/utils/format';
import { type Approval, APPROVAL_STATUS, DecideDialog } from '@/components/shared/approval-trail';
import { None, TitleCell } from '@/components/shared/cells';
import { PanelView } from '@/components/shared/record-view';
import { useCan } from '@/hooks/use-session';
import { useRefresh } from '@/hooks/use-refresh';
import { idOf, labels, optionOf } from '@/lib/values';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf, Ref } from '@/types/api';

export const KINDS: Record<string, string> = { EXPENSE: 'Spending', PURCHASE: 'Purchase', VACANCY: 'Vacancy', OFFER: 'Job offer', PAYROLL: 'Payroll', DOCUMENT: 'Document' };

const COLUMNS: Column<Approval>[] = [
  { id: 'title', header: 'Request', cell: (r) => <TitleCell to={r.link} title={r.title} detail={r.detail} /> },
  { id: 'kind', header: 'Kind', cell: (r) => KINDS[r.kind] },
  { id: 'amount', header: 'Amount', align: 'right', cell: (r) => (r.amount === null ? <None /> : money(r.amount)) },
  { id: 'by', header: 'Asked by', cell: (r) => <span>{r.requestedBy}<span className="block text-[13px] text-muted">{ago(r.createdAt)}</span></span> },
  { id: 'step', header: 'Now with', cell: (r) => r.steps.find((s) => s.status === 'WAITING')?.label ?? <span className="text-muted">Finished</span> },
  { id: 'status', header: 'Status', cell: (r) => <Badge tone={APPROVAL_STATUS[r.status].tone}>{APPROVAL_STATUS[r.status].label}</Badge> },
];

export function ApprovalsPage() {
  const can = useCan();
  const go = useNavigate();
  const list = useListState('');
  const mine = list.values.show !== 'all';
  const [acting, setActing] = useState<{ row: Approval; to: 'APPROVED' | 'REJECTED' } | null>(null);
  const params = { mine: mine || undefined, kind: list.values.kind, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['approvals', params], queryFn: () => api.get<PageOf<Approval>>('/approvals', params), placeholderData: keepPreviousData });
  return (
    <Page title="Approvals" description="Spending, purchases, hiring, payroll and documents that need an answer. Nobody can approve their own." actions={can('approvals.manage') && <Button onClick={() => void go('/approvals/rules')}>Who approves what</Button>}>
      <DataTable
        name="approvals" columns={COLUMNS} query={query} list={list} noun={['request', 'requests']} searchPlaceholder="Search title or person" filterKeys={['kind']}
        filters={
          <>
            <div className="flex rounded-md border border-line-strong bg-surface p-0.5" role="group" aria-label="Which requests">
              {[['mine', 'Waiting for me'], ['all', 'All of mine']].map(([k, l]) => <button key={k} type="button" aria-pressed={mine === (k === 'mine')} onClick={() => list.set({ show: k === 'all' ? 'all' : null })} className="h-7.5 rounded-sm px-3 text-[13px] font-medium text-ink-soft aria-pressed:bg-brand aria-pressed:text-white">{l}</button>)}
            </div>
            <FilterSelect label="Kind" value={list.values.kind} onChange={(kind) => list.set({ kind })} options={labels(KINDS)} />
          </>
        }
        onRowClick={(r) => void go(r.link)}
        rowActions={(r) => r.canDecide && (
          <span className="flex justify-end gap-1.5">
            <Button size="sm" onClick={() => setActing({ row: r, to: 'REJECTED' })}>Turn down</Button>
            <Button size="sm" variant="primary" onClick={() => setActing({ row: r, to: 'APPROVED' })}>Approve</Button>
          </span>
        )}
        empty={mine ? { title: 'Nothing is waiting for you', body: 'New requests appear here, and you get a notification.' } : { title: 'No requests yet', body: 'Anything you ask for or answer is kept here.' }}
      />
      {acting && <DecideDialog approval={acting.row} decision={acting.to} onClose={() => setActing(null)} />}
    </Page>
  );
}

// ---- Rules

type Approver = 'MANAGER' | 'DEPARTMENT_HEAD' | 'ROLE';
interface Rule { id: string; kind: string; name: string; minAmount: number | null; department: Ref | null; category: Ref | null; requesterRole: Ref | null; steps: { approver: Approver; role: Ref | null; label: string }[] }
const WHO = { MANAGER: 'Their manager', DEPARTMENT_HEAD: 'Head of the department', ROLE: 'Anyone with a role' };
const step = z.object({ approver: z.enum(['MANAGER', 'DEPARTMENT_HEAD', 'ROLE']), role: optionalPick }).refine((s) => s.approver !== 'ROLE' || s.role, { path: ['role'], message: 'Choose a role.' });
const schema = z.object({ kind: z.string(), name: requiredText(), minAmount: optionalAmount, department: optionalPick, category: optionalPick, requesterRole: optionalPick, steps: z.array(step).min(1, 'Add at least one step.').max(6, 'Use 6 steps or fewer.') });

/** Roles have no archive, so they are listed without a status filter. */
const roleSource = { key: 'roles', load: async (search: string) => (await api.get<PageOf<Ref> | Ref[]>('/roles', {}).then((r) => (Array.isArray(r) ? r : r.data))).filter((r) => r.name.toLowerCase().includes(search.toLowerCase())) };

function RuleForm({ rule, open, onClose }: { rule: Rule | null; open: boolean; onClose: () => void }) {
  const refresh = useRefresh();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { kind: rule?.kind ?? 'EXPENSE', name: rule?.name ?? '', minAmount: rule?.minAmount ? String(rule.minAmount) : '', department: optionOf(rule?.department), category: optionOf(rule?.category), requesterRole: optionOf(rule?.requesterRole), steps: rule?.steps.map((s) => ({ approver: s.approver, role: optionOf(s.role) })) ?? [{ approver: 'MANAGER' as Approver, role: null }] },
  });
  const steps = useFieldArray({ control: form.control, name: 'steps' });
  const [kind, now] = useWatch({ control: form.control, name: ['kind', 'steps'] });
  const priced = ['EXPENSE', 'PURCHASE', 'OFFER', 'PAYROLL'].includes(kind);
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={rule ? 'Edit approval rule' : 'Add an approval rule'} saveLabel="Save rule" success="Rule saved" description="Applies to new requests. Ones already waiting keep the steps they started with."
      onSave={async (v) => {
        const body = { kind: v.kind, name: v.name, minAmount: priced ? toNumber(v.minAmount) : null, departmentId: idOf(v.department), categoryId: v.kind === 'EXPENSE' ? idOf(v.category) : null, requesterRoleId: idOf(v.requesterRole), steps: v.steps.map((s) => ({ approver: s.approver, roleId: s.approver === 'ROLE' ? idOf(s.role) : null })) };
        await (rule ? api.patch(`/approval-rules/${rule.id}`, body) : api.post('/approval-rules', body));
        refresh();
      }}
    >
      {!rule && <SelectField control={form.control} name="kind" label="For" options={labels(KINDS)} required />}
      <TextField control={form.control} name="name" label="Name" placeholder="Large spending" required />
      {priced && <TextField control={form.control} name="minAmount" label="From this amount (₦)" hint="Leave empty for any amount." inputMode="decimal" className="half" />}
      <PickerField control={form.control} name="department" label="Only for department" source={recordSource('departments')} noneLabel="Any department" placeholder="Any department" className="half" />
      {kind === 'EXPENSE' && <PickerField control={form.control} name="category" label="Only for category" source={recordSource('expense-categories')} noneLabel="Any category" placeholder="Any category" className="half" />}
      <PickerField control={form.control} name="requesterRole" label="Only when asked by" source={roleSource} noneLabel="Anyone" placeholder="Anyone" className="half" />
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">Who answers, in order</legend>
        <ol className="space-y-2">
          {steps.fields.map((f, i) => (
            <li key={f.id}>
              {i > 0 && <ArrowDown aria-hidden className="mx-3 mb-2 size-4 text-muted" />}
              <div className="flex items-start gap-2">
                <SelectField control={form.control} name={`steps.${i}.approver`} label={`Step ${i + 1}`} options={labels(WHO)} className="flex-1" />
                {now[i]?.approver === 'ROLE' && <PickerField control={form.control} name={`steps.${i}.role`} label="Role" source={roleSource} placeholder="Choose a role" required className="flex-1" />}
                {steps.fields.length > 1 && <Button variant="ghost" size="icon" className="mt-6" aria-label={`Remove step ${i + 1}`} icon={<Trash2 />} onClick={() => steps.remove(i)} />}
              </div>
            </li>
          ))}
        </ol>
        {form.formState.errors.steps?.message && <p role="alert" className="mt-1 text-[13px] text-danger">{form.formState.errors.steps.message}</p>}
        {steps.fields.length < 6 && <Button size="sm" icon={<Plus />} className="mt-3" onClick={() => steps.append({ approver: 'ROLE', role: null })}>Add a step</Button>}
      </fieldset>
    </FormDrawer>
  );
}

export function ApprovalRulesPage() {
  const refresh = useRefresh();
  const query = useQuery({ queryKey: ['approval-rules'], queryFn: () => api.get<Rule[]>('/approval-rules') });
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const [removing, setRemoving] = useState<Rule | null>(null);
  const when = (r: Rule) => [r.minAmount ? `${money(r.minAmount)} or more` : null, r.department?.name, r.category?.name, r.requesterRole && `asked by ${r.requesterRole.name}`].filter(Boolean).join(', ') || 'Everything else';
  return (
    <Page title="Who approves what" description="The most exact rule wins. When a step has nobody to answer it, that step is skipped, and a Super Administrator answers if none are left." actions={<Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>Add rule</Button>}>
      <PanelView query={query}>
        {(rules) => (
          <div className="grid items-start gap-5 xl:grid-cols-2">
            {Object.entries(KINDS).map(([kind, label]) => (
              <Panel key={kind} title={label} flush>
                <ul className="divide-y divide-line">
                  {rules.filter((r) => r.kind === kind).map((r) => (
                    <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{r.name}</p>
                        <p className="text-[13px] text-muted">{when(r)}</p>
                        <p className="mt-1 text-ink-soft">{r.steps.map((s) => s.label).join(', then ')}</p>
                      </div>
                      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${r.name}`} icon={<Pencil />} onClick={() => setEditing(r)} />
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${r.name}`} icon={<Trash2 />} onClick={() => setRemoving(r)} />
                    </li>
                  ))}
                  {!rules.some((r) => r.kind === kind) && <li className="px-4 py-3 text-muted">No rule yet, so a Super Administrator answers.</li>}
                </ul>
              </Panel>
            ))}
          </div>
        )}
      </PanelView>
      {editing && <RuleForm key={editing === 'new' ? 'new' : editing.id} rule={editing === 'new' ? null : editing} open onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!removing} onOpenChange={() => setRemoving(null)} title={`Remove “${removing?.name}”?`} body="New requests will follow the next rule that fits." confirmLabel="Remove" danger success="Rule removed" onConfirm={() => api.post(`/approval-rules/${removing!.id}/remove`).then(refresh)} />
    </Page>
  );
}
