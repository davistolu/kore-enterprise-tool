import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { PickerField, SelectField, SwitchField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { code, optionalPick, optionalText, requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { peopleSource, recordSource } from '@/services/record-sources';
import { fullName } from '@kore/ui/utils/format';
import type { FormProps } from './record-list';
import { type Branch, type Company, type Department, type Location, LOCATION_KINDS, type Position } from './types';

const save = (path: string, id: string | undefined, body: object) => (id ? api.patch(`/${path}/${id}`, body) : api.post(`/${path}`, body));
const CODE_HINT = 'A short reference, such as LAG-HQ. Each one is used once.';

const companySchema = z.object({ name: requiredText(), code, kind: z.enum(['PARENT', 'SUBSIDIARY']), parent: optionalPick, registrationNumber: optionalText(60), taxNumber: optionalText(60) });

export function CompanyForm({ record: r, open, onClose, onSaved }: FormProps<Company>) {
  const form = useForm({ resolver: zodResolver(companySchema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', kind: r?.kind ?? 'SUBSIDIARY', parent: r?.parent ?? null, registrationNumber: r?.registrationNumber ?? '', taxNumber: r?.taxNumber ?? '' } });
  const kind = useWatch({ control: form.control, name: 'kind' });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit company' : 'Add company'} saveLabel={r ? 'Save changes' : 'Add company'} success={r ? 'Company saved' : 'Company added'} fieldNames={{ parentId: 'parent' }}
      onSave={async ({ parent, ...v }) => { await save('companies', r?.id, { ...v, parentId: v.kind === 'SUBSIDIARY' ? (parent?.id ?? null) : null }); onSaved(); }}
    >
      <TextField control={form.control} name="name" label="Company name" required />
      <TextField control={form.control} name="code" label="Code" hint={CODE_HINT} required className="half" />
      <SelectField control={form.control} name="kind" label="Type" required className="half" options={[{ value: 'PARENT', label: 'Parent company' }, { value: 'SUBSIDIARY', label: 'Subsidiary' }]} />
      {kind === 'SUBSIDIARY' && <PickerField control={form.control} name="parent" label="Owned by" source={recordSource('companies')} noneLabel="None" />}
      <TextField control={form.control} name="registrationNumber" label="Registration number" className="half" />
      <TextField control={form.control} name="taxNumber" label="Tax number" className="half" />
    </FormDrawer>
  );
}

const branchSchema = z.object({ name: requiredText(), code, company: requiredPick, address: optionalText(250), city: optionalText(80), state: optionalText(80), country: requiredText(80), phone: optionalText(30), isHeadOffice: z.boolean() });

export function BranchForm({ record: r, open, onClose, onSaved }: FormProps<Branch>) {
  const form = useForm({ resolver: zodResolver(branchSchema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', company: r?.company ?? null, address: r?.address ?? '', city: r?.city ?? '', state: r?.state ?? '', country: r?.country ?? 'Nigeria', phone: r?.phone ?? '', isHeadOffice: r?.isHeadOffice ?? false } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit branch' : 'Add branch'} saveLabel={r ? 'Save changes' : 'Add branch'} success={r ? 'Branch saved' : 'Branch added'} fieldNames={{ companyId: 'company' }}
      onSave={async ({ company, ...v }) => { await save('branches', r?.id, { ...v, companyId: company?.id }); onSaved(); }}
    >
      <TextField control={form.control} name="name" label="Branch name" required />
      <TextField control={form.control} name="code" label="Code" hint={CODE_HINT} required className="half" />
      <PickerField control={form.control} name="company" label="Company" source={recordSource('companies')} required className="half" />
      <TextField control={form.control} name="address" label="Street address" />
      <TextField control={form.control} name="city" label="City" className="half" />
      <TextField control={form.control} name="state" label="State" className="half" />
      <TextField control={form.control} name="country" label="Country" required className="half" />
      <TextField control={form.control} name="phone" label="Phone" type="tel" className="half" />
      <SwitchField control={form.control} name="isHeadOffice" label="Head office" hint="Each company has one. Turning this on moves it from the current head office." />
    </FormDrawer>
  );
}

const KINDS = Object.entries(LOCATION_KINDS).map(([value, label]) => ({ value, label }));
const locationSchema = z.object({ name: requiredText(), code, branch: requiredPick, parent: optionalPick, kind: z.enum(Object.keys(LOCATION_KINDS) as [keyof typeof LOCATION_KINDS]), isRestricted: z.boolean(), description: optionalText(300) });

export function LocationForm({ record: r, open, onClose, onSaved }: FormProps<Location>) {
  const form = useForm({ resolver: zodResolver(locationSchema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', branch: r?.branch ?? null, parent: r?.parent ?? null, kind: r?.kind ?? 'OFFICE', isRestricted: r?.isRestricted ?? false, description: r?.description ?? '' } });
  const branch = useWatch({ control: form.control, name: 'branch' });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit location' : 'Add location'} saveLabel={r ? 'Save changes' : 'Add location'} success={r ? 'Location saved' : 'Location added'} fieldNames={{ branchId: 'branch', parentId: 'parent' }}
      onSave={async ({ branch: b, parent, ...v }) => { await save('locations', r?.id, { ...v, branchId: b?.id, parentId: parent?.id ?? null }); onSaved(); }}
    >
      <TextField control={form.control} name="name" label="Location name" required />
      <TextField control={form.control} name="code" label="Code" hint={CODE_HINT} required className="half" />
      <SelectField control={form.control} name="kind" label="Type" required className="half" options={KINDS} />
      <PickerField control={form.control} name="branch" label="Branch" source={recordSource('branches')} required className="half" />
      <PickerField control={form.control} name="parent" label="Inside" hint="Such as the floor a room is on." source={recordSource('locations', { branchId: branch?.id })} disabled={!branch} placeholder={branch ? 'Choose' : 'Choose a branch first'} noneLabel="Not inside another location" className="half" />
      <SwitchField control={form.control} name="isRestricted" label="Restricted area" hint="People need special permission to enter." />
      <TextAreaField control={form.control} name="description" label="Notes" maxLength={300} />
    </FormDrawer>
  );
}

const departmentSchema = z.object({ name: requiredText(), code, company: requiredPick, branch: optionalPick, parent: optionalPick, head: optionalPick, description: optionalText(500) });

export function DepartmentForm({ record: r, open, onClose, onSaved }: FormProps<Department>) {
  const form = useForm({ resolver: zodResolver(departmentSchema), defaultValues: { name: r?.name ?? '', code: r?.code ?? '', company: r?.company ?? null, branch: r?.branch ?? null, parent: r?.parent ?? null, head: r?.head ? { id: r.head.id, name: fullName(r.head) } : null, description: r?.description ?? '' } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit department' : 'Add department'} saveLabel={r ? 'Save changes' : 'Add department'} success={r ? 'Department saved' : 'Department added'}
      fieldNames={{ companyId: 'company', branchId: 'branch', parentId: 'parent', headUserId: 'head' }}
      onSave={async ({ company, branch, parent, head, ...v }) => { await save('departments', r?.id, { ...v, companyId: company?.id, branchId: branch?.id ?? null, parentId: parent?.id ?? null, headUserId: head?.id ?? null }); onSaved(); }}
    >
      <TextField control={form.control} name="name" label="Department name" required />
      <TextField control={form.control} name="code" label="Code" hint="A short reference, such as FIN." required className="half" />
      <PickerField control={form.control} name="company" label="Company" source={recordSource('companies')} required className="half" />
      <PickerField control={form.control} name="branch" label="Main branch" source={recordSource('branches')} noneLabel="No main branch" className="half" />
      <PickerField control={form.control} name="parent" label="Reports to" source={recordSource('departments')} noneLabel="No other department" className="half" />
      <PickerField control={form.control} name="head" label="Head of department" hint="Gets approval requests from this department." source={peopleSource} noneLabel="Nobody yet" />
      <TextAreaField control={form.control} name="description" label="What this department does" maxLength={500} />
    </FormDrawer>
  );
}

const positionSchema = z.object({ title: requiredText(), code, department: requiredPick, grade: optionalText(40), description: optionalText(1000) });

export function PositionForm({ record: r, open, onClose, onSaved }: FormProps<Position>) {
  const form = useForm({ resolver: zodResolver(positionSchema), defaultValues: { title: r?.title ?? '', code: r?.code ?? '', department: r?.department ?? null, grade: r?.grade ?? '', description: r?.description ?? '' } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={r ? 'Edit job position' : 'Add job position'} saveLabel={r ? 'Save changes' : 'Add position'} success={r ? 'Position saved' : 'Position added'} fieldNames={{ departmentId: 'department' }}
      onSave={async ({ department, ...v }) => { await save('positions', r?.id, { ...v, departmentId: department?.id }); onSaved(); }}
    >
      <TextField control={form.control} name="title" label="Job title" required />
      <PickerField control={form.control} name="department" label="Department" source={recordSource('departments')} required />
      <TextField control={form.control} name="code" label="Code" hint="A short reference, such as FIN-ACC." required className="half" />
      <TextField control={form.control} name="grade" label="Grade" hint="If your company uses grades." className="half" />
      <TextAreaField control={form.control} name="description" label="Main duties" rows={5} maxLength={1000} />
    </FormDrawer>
  );
}
