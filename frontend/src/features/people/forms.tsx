import { zodResolver } from '@hookform/resolvers/zod';
import { format } from 'date-fns';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DateField, PickerField, SelectField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { optionalEmail, optionalPick, optionalText, requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { employeeSource, peopleSource, recordSource } from '@/services/record-sources';
import { fullName } from '@kore/ui/utils/format';
import { type EmployeeRecord, EMPLOYMENT_TYPES, type EmployeeStatus, type PrivateDetails } from './types';

interface FormProps { open: boolean; onClose: () => void; onSaved: (id: string) => void }
const day = z.string().min(1, 'Choose a date.');
const types = Object.keys(EMPLOYMENT_TYPES) as [keyof typeof EMPLOYMENT_TYPES];

const schema = z.object({
  firstName: requiredText(80), middleName: optionalText(80), lastName: requiredText(80), workEmail: optionalEmail, workPhone: optionalText(30), employmentType: z.enum(types), startDate: day,
  branch: requiredPick, department: requiredPick, position: optionalPick, manager: optionalPick, shift: optionalPick, user: optionalPick,
});

export function EmployeeForm({ employee: e, open, onClose, onSaved }: FormProps & { employee: EmployeeRecord | null }) {
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      firstName: e?.firstName ?? '', middleName: e?.middleName ?? '', lastName: e?.lastName ?? '', workEmail: e?.workEmail ?? '', workPhone: e?.workPhone ?? '', employmentType: e?.employmentType ?? ('FULL_TIME' as const), startDate: e?.startDate.slice(0, 10) ?? format(new Date(), 'yyyy-MM-dd'),
      branch: e?.branch ?? null, department: e?.department ?? null, position: e?.position ? { id: e.position.id, name: e.position.title } : null, manager: e?.manager ? { id: e.manager.id, name: fullName(e.manager) } : null, shift: e?.shift ?? null, user: e?.user ? { id: e.user.id, name: e.user.email } : null,
    },
  });
  const c = form.control;
  const department = useWatch({ control: c, name: 'department' });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={e ? 'Edit employee' : 'Add employee'} description={e ? undefined : 'Their staff number is given automatically. You then get a link to send them, so they can fill in their own details and photo.'} saveLabel={e ? 'Save changes' : 'Add employee'} success={e ? 'Employee saved' : 'Employee added'}
      fieldNames={{ branchId: 'branch', departmentId: 'department', positionId: 'position', managerId: 'manager', shiftId: 'shift', userId: 'user' }}
      onSave={async ({ branch, department: d, position, manager, shift, user, ...v }) => {
        const body = { ...v, middleName: v.middleName || null, workEmail: v.workEmail || null, workPhone: v.workPhone || null, branchId: branch?.id, departmentId: d?.id, positionId: position?.id ?? null, managerId: manager?.id ?? null, shiftId: shift?.id ?? null, userId: user?.id ?? null };
        const saved = await (e ? api.patch<{ id: string }>(`/employees/${e.id}`, body) : api.post<{ id: string }>('/employees', body));
        onSaved(saved.id);
      }}
    >
      <TextField control={c} name="firstName" label="First name" required className="half" />
      <TextField control={c} name="lastName" label="Last name" required className="half" />
      <TextField control={c} name="middleName" label="Middle name" className="half" />
      <SelectField control={c} name="employmentType" label="Type of employment" required className="half" options={Object.entries(EMPLOYMENT_TYPES).map(([value, label]) => ({ value, label }))} />
      <PickerField control={c} name="branch" label="Branch" source={recordSource('branches')} required className="half" />
      <DateField control={c} name="startDate" label="Start date" required className="half" />
      <PickerField control={c} name="department" label="Department" source={recordSource('departments')} required className="half" />
      <PickerField control={c} name="position" label="Job position" source={recordSource('positions', department ? { departmentId: department.id } : {})} noneLabel="Not set" className="half" />
      <PickerField control={c} name="manager" label="Manager" source={employeeSource} noneLabel="No manager" className="half" />
      <PickerField control={c} name="shift" label="Shift" source={recordSource('shifts')} noneLabel="No fixed hours" hint="Used to work out lateness and overtime." className="half" />
      <TextField control={c} name="workEmail" label="Work email" type="email" className="half" />
      <TextField control={c} name="workPhone" label="Work phone" type="tel" className="half" />
      <PickerField control={c} name="user" label="Sign-in account" source={peopleSource} noneLabel="No account" hint="Lets them see their own attendance and card. Many staff don’t need one." />
    </FormDrawer>
  );
}

const privateSchema = z.object({ personalEmail: optionalEmail, personalPhone: optionalText(30), dateOfBirth: z.string(), address: optionalText(250), nextOfKinName: optionalText(120), nextOfKinPhone: optionalText(30), nextOfKinRelation: optionalText(40) });

export function PrivateForm({ id, details: d, open, onClose, onSaved }: FormProps & { id: string; details: PrivateDetails }) {
  const form = useForm({ resolver: zodResolver(privateSchema), defaultValues: { personalEmail: d.personalEmail ?? '', personalPhone: d.personalPhone ?? '', dateOfBirth: d.dateOfBirth?.slice(0, 10) ?? '', address: d.address ?? '', nextOfKinName: d.nextOfKinName ?? '', nextOfKinPhone: d.nextOfKinPhone ?? '', nextOfKinRelation: d.nextOfKinRelation ?? '' } });
  const c = form.control;
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title="Edit private details" description="Only people with permission can see these." saveLabel="Save changes" success="Private details saved"
      onSave={async (v) => { await api.patch(`/employees/${id}/private`, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x || null]))); onSaved(id); }}
    >
      <TextField control={c} name="personalPhone" label="Personal phone" type="tel" className="half" />
      <TextField control={c} name="personalEmail" label="Personal email" type="email" className="half" />
      <DateField control={c} name="dateOfBirth" label="Date of birth" max={format(new Date(), 'yyyy-MM-dd')} className="half" />
      <TextAreaField control={c} name="address" label="Home address" rows={2} />
      <TextField control={c} name="nextOfKinName" label="Next of kin" />
      <TextField control={c} name="nextOfKinPhone" label="Next of kin’s phone" type="tel" className="half" />
      <TextField control={c} name="nextOfKinRelation" label="Relationship" placeholder="Such as sister" className="half" />
    </FormDrawer>
  );
}

/** What each change is called on the button, and what else it sets off. */
export const STATUS_ACTIONS: Record<EmployeeStatus, { label: string; done: string; explain: string; danger?: boolean }> = {
  ACTIVE: { label: 'Mark as working', done: 'Now working', explain: 'They can be given a staff card and their attendance counts from this date.' },
  SUSPENDED: { label: 'Suspend', done: 'Employee suspended', explain: 'Their card stops working at every office until you mark them as working again.', danger: true },
  LEFT: { label: 'End employment', done: 'Employment ended', explain: 'Their staff card is cancelled, their account is closed and their manager is told. Their history is kept.', danger: true },
  ONBOARDING: { label: 'Starting soon', done: 'Saved', explain: '' },
};

export function StatusForm({ employee: e, to, open, onClose, onSaved }: FormProps & { employee: EmployeeRecord; to: EmployeeStatus }) {
  const action = STATUS_ACTIONS[to];
  const needsReason = to === 'SUSPENDED' || to === 'LEFT';
  const form = useForm({ resolver: zodResolver(z.object({ effectiveOn: day, reason: needsReason ? requiredText(300) : optionalText(300) })), defaultValues: { effectiveOn: format(new Date(), 'yyyy-MM-dd'), reason: '' } });
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={`${action.label}: ${fullName(e)}`} description={action.explain} saveLabel={action.label} success={action.done}
      onSave={async (v) => { await api.post(`/employees/${e.id}/status`, { to, effectiveOn: v.effectiveOn, reason: v.reason || null }); onSaved(e.id); }}
    >
      <DateField control={form.control} name="effectiveOn" label={to === 'LEFT' ? 'Last working day' : 'From'} required className="half" />
      <TextAreaField control={form.control} name="reason" label="Reason" required={needsReason} hint="Kept in their history." rows={3} />
    </FormDrawer>
  );
}
