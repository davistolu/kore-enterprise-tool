import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { type Column, DataTable } from '@kore/ui/components/data-display/data-table';
import { DetailList } from '@kore/ui/components/data-display/details';
import { DateField, SelectField, SwitchField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { amount, chosenDay, code, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { day, fullName, money } from '@kore/ui/utils/format';
import { None } from '@/components/shared/cells';
import { PanelView } from '@/components/shared/record-view';
import { type FormProps, RecordList } from '@/features/organisation/record-list';
import { useRefresh } from '@/hooks/use-refresh';
import { useCan, useMe } from '@/hooks/use-session';
import { textOrNull, today } from '@/lib/values';
import type { Page as PageOf } from '@/types/api';
import type { Component, SalaryRecord, SalaryRow } from './types';

const usual = (c: { calculation: string }, n: number) => (c.calculation === 'FIXED' ? money(n) : `${n}% of basic pay`);

const schema = z.object({ basic: amount, effectiveFrom: chosenDay, bankName: optionalText(80), bankAccount: optionalText(40), accountName: optionalText(120), reason: optionalText(300), items: z.array(z.object({ componentId: z.string().min(1, 'Choose one.'), amount })) });
function SalaryForm({ record: r, components, onClose }: { record: SalaryRecord; components: Component[]; onClose: () => void }) {
  const refresh = useRefresh();
  const now = r.history[0];
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { basic: now ? String(now.basic) : '', effectiveFrom: now ? today() : today().slice(0, 8) + '01', bankName: now?.bankName ?? '', bankAccount: now?.bankAccount ?? '', accountName: now?.accountName ?? fullName(r.employee), reason: '', items: now?.items.map((i) => ({ componentId: i.componentId, amount: String(i.amount) })) ?? [] } });
  const items = useFieldArray({ control: form.control, name: 'items' });
  const chosen = useWatch({ control: form.control, name: 'items' });
  return (
    <FormDrawer
      open onClose={onClose} form={form} title={`${now ? 'Change' : 'Set'} ${r.employee.firstName}’s salary`} description="The old salary is kept in their history." saveLabel="Save salary" success="Salary saved"
      onSave={(v) => api.post(`/payroll/salaries/${r.employee.id}`, { basic: Number(v.basic), effectiveFrom: v.effectiveFrom, bankName: textOrNull(v.bankName), bankAccount: textOrNull(v.bankAccount), accountName: textOrNull(v.accountName), reason: textOrNull(v.reason), items: v.items.map((i) => ({ componentId: i.componentId, amount: Number(i.amount) })) }).then(refresh)}
    >
      <TextField control={form.control} name="basic" label="Basic pay each month (₦)" inputMode="decimal" required className="half" />
      <DateField control={form.control} name="effectiveFrom" label="From" required className="half" />
      <fieldset>
        <legend className="text-[13px] font-medium">Other parts of pay</legend>
        <p className="mb-2 text-[13px] text-muted">Only add the ones where {r.employee.firstName} has their own figure. {components.filter((c) => c.forEveryone).map((c) => c.name).join(', ')} already apply to everyone.</p>
        <ul className="space-y-2">
          {items.fields.map((f, i) => {
            const c = components.find((x) => x.id === chosen[i]?.componentId);
            return <li key={f.id} className="flex items-start gap-2"><SelectField control={form.control} name={`items.${i}.componentId`} label="Part" placeholder="Choose" options={components.map((x) => ({ value: x.id, label: x.name }))} className="flex-1" /><TextField control={form.control} name={`items.${i}.amount`} label={c?.calculation === 'PERCENT_OF_BASIC' ? 'Percent of basic' : 'Amount (₦)'} inputMode="decimal" className="flex-1" /><Button variant="ghost" size="icon" className="mt-6" aria-label={`Remove part ${i + 1}`} icon={<Trash2 />} onClick={() => items.remove(i)} /></li>;
          })}
        </ul>
        <Button size="sm" icon={<Plus />} className="mt-2" onClick={() => items.append({ componentId: '', amount: '' })}>Add a part</Button>
      </fieldset>
      <TextField control={form.control} name="bankName" label="Bank" className="half" />
      <TextField control={form.control} name="bankAccount" label="Account number" inputMode="numeric" className="half" />
      <TextField control={form.control} name="accountName" label="Name on the account" />
      <TextField control={form.control} name="reason" label="Why it changed" placeholder="Yearly review" />
    </FormDrawer>
  );
}

/** One person's pay now, and every salary they had before. */
export function SalaryDetails({ id, own }: { id: string; own: boolean }) {
  const can = useCan();
  const query = useQuery({ queryKey: ['payroll', 'salaries', id], queryFn: () => api.get<SalaryRecord>(`/payroll/salaries/${id}`) });
  const components = useQuery({ queryKey: ['salary-components', 'all'], queryFn: () => api.get<PageOf<Component>>('/salary-components', { status: 'ACTIVE', pageSize: 100 }) }).data?.data;
  const [editing, setEditing] = useState(false);
  return (
    <PanelView query={query}>
      {(r) => {
        const [now, ...before] = r.history;
        return (
          <div className="space-y-5">
            {now ? (
              <>
                <div><p className="text-[13px] text-muted">Basic pay each month, from {day(now.effectiveFrom)}</p><p className="text-3xl font-semibold tabular-nums">{money(now.basic)}</p></div>
                {now.items.length > 0 && <dl className="divide-y divide-line border-y border-line">{now.items.map((i) => <div key={i.componentId} className="flex justify-between gap-4 py-2"><dt>{i.name}<span className="ml-2 text-[13px] text-muted">{i.kind === 'EARNING' ? 'added' : 'taken off'}</span></dt><dd className="tabular-nums">{usual(i, i.amount)}</dd></div>)}</dl>}
                <DetailList className="xl:grid-cols-2" items={[['Bank', now.bankName], ['Account number', now.bankAccount], ['Name on the account', now.accountName], ['Set by', `${now.byName}, ${day(now.createdAt)}`]]} />
              </>
            ) : <p className="text-muted">No salary set, so {r.employee.firstName} is left out of payroll.</p>}
            {can('payroll.manage') && !own && components && <Button icon={<Pencil />} onClick={() => setEditing(true)}>{now ? 'Change salary' : 'Set salary'}</Button>}
            {own && <p className="text-[13px] text-muted">You can’t change your own salary.</p>}
            {before.length > 0 && <section><h3 className="mb-1 font-medium">Before</h3><ul className="divide-y divide-line border-y border-line">{before.map((h) => <li key={h.id} className="flex justify-between gap-4 py-2"><span>From {day(h.effectiveFrom)}{h.reason && <span className="block text-[13px] text-muted">{h.reason}</span>}</span><span className="tabular-nums">{money(h.basic)}</span></li>)}</ul></section>}
            {editing && components && <SalaryForm record={r} components={components} onClose={() => setEditing(false)} />}
          </div>
        );
      }}
    </PanelView>
  );
}

const COLUMNS: Column<SalaryRow>[] = [
  { id: 'name', header: 'Name', cell: (s) => <span className="font-medium">{fullName(s)}<span className="block text-[13px] font-normal text-muted">{s.staffNumber}</span></span> },
  { id: 'department', header: 'Department', cell: (s) => s.department.name },
  { id: 'basic', header: 'Basic pay', align: 'right', cell: (s) => (s.basic === null ? <span className="text-warning">Not set</span> : money(s.basic)) },
  { id: 'from', header: 'Since', cell: (s) => (s.effectiveFrom ? day(s.effectiveFrom) : <None>Never set</None>) },
  { id: 'bank', header: 'Bank account', cell: (s) => (s.hasBank ? 'On file' : <span className="text-warning">Missing</span>) },
];
export function SalariesPage() {
  const me = useMe();
  const list = useListState('');
  const missing = list.values.show === 'missing';
  const params = { missing: missing || undefined, search: list.search, page: list.page, pageSize: list.pageSize };
  const query = useQuery({ queryKey: ['payroll', 'salaries', params], queryFn: () => api.get<PageOf<SalaryRow>>('/payroll/salaries', params), placeholderData: keepPreviousData });
  const open = list.values.open;
  const row = query.data?.data.find((s) => s.id === open);
  return (
    <Page title="Salaries" description="What each person earns, and where it’s paid.">
      <DataTable name="salaries" columns={COLUMNS} query={query} list={list} noun={['person', 'people']} searchPlaceholder="Search name or staff number" filterKeys={['show']} filters={<Button aria-pressed={missing} variant={missing ? 'primary' : 'secondary'} onClick={() => list.set({ show: missing ? null : 'missing' })}>No salary yet</Button>} onRowClick={(s) => list.set({ open: s.id })} empty={{ title: missing ? 'Everyone has a salary' : 'No employees yet', body: missing ? 'Nobody is left out of payroll.' : 'Add employees first.' }} />
      {open && <Drawer open onOpenChange={() => list.set({ open: null })} title={row ? fullName(row) : 'Salary'} description={row && `${row.staffNumber}, ${row.department.name}`}><SalaryDetails id={open} own={me.employee?.id === open} /></Drawer>}
    </Page>
  );
}

const part = z.object({ name: requiredText(60), code, kind: z.string(), calculation: z.string(), usual: amount, forEveryone: z.boolean() });
function ComponentForm({ record: r, open, onClose, onSaved }: FormProps<Component>) {
  const form = useForm({ resolver: zodResolver(part), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', kind: r?.kind ?? 'EARNING', calculation: r?.calculation ?? 'FIXED', usual: r ? String(r.usual) : '', forEveryone: r?.forEveryone ?? false } });
  const calculation = useWatch({ control: form.control, name: 'calculation' });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title={r ? 'Edit part of pay' : 'Add a part of pay'} description="Used the next time payroll is worked out. Finished months don’t change." saveLabel="Save" success="Saved" onSave={async (v) => { const body = { ...v, usual: Number(v.usual) }; await (r ? api.patch(`/salary-components/${r.id}`, body) : api.post('/salary-components', body)); onSaved(); }}>
      <TextField control={form.control} name="name" label="Name" placeholder="Housing" required className="half" />
      <TextField control={form.control} name="code" label="Short code" required className="half" />
      <SelectField control={form.control} name="kind" label="Which way" options={[{ value: 'EARNING', label: 'Added to pay' }, { value: 'DEDUCTION', label: 'Taken off' }]} className="half" />
      <SelectField control={form.control} name="calculation" label="How it’s worked out" options={[{ value: 'FIXED', label: 'Fixed amount' }, { value: 'PERCENT_OF_BASIC', label: 'Percent of basic pay' }]} className="half" />
      <TextField control={form.control} name="usual" label={calculation === 'FIXED' ? 'Usual amount (₦)' : 'Usual percent'} inputMode="decimal" required />
      <SwitchField control={form.control} name="forEveryone" label="Applies to everyone" />
    </FormDrawer>
  );
}
const PARTS: Column<Component>[] = [{ id: 'name', header: 'Name', sort: 'name', cell: (c) => <span className="font-medium">{c.name}</span> }, { id: 'kind', header: 'Which way', cell: (c) => (c.kind === 'EARNING' ? 'Added to pay' : 'Taken off') }, { id: 'usual', header: 'Usual', align: 'right', cell: (c) => usual(c, c.usual) }, { id: 'who', header: 'For', cell: (c) => (c.forEveryone ? 'Everyone' : 'Only people who have it') }, { id: 'code', header: 'Code', sort: 'code', cell: (c) => c.code }];
export const PayPartsPage = () => <RecordList<Component> resource="salary-components" title="Parts of pay" description="Allowances and deductions. Tax and pension figures should be checked by your accountant." noun={['part', 'parts']} columns={PARTS} nameOf={(c) => c.name} defaultSort="name:asc" managePermission="payroll.manage" Form={ComponentForm} emptyBody="Add housing, transport, pension or tax." noExport />;
