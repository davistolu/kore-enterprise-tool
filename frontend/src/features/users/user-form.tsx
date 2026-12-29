import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { PickerField, TextField } from '@kore/ui/components/forms/fields';
import { email, optionalPick, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import type { MadeLink } from '@/components/shared/link-dialog';
import { recordSource } from '@/services/record-sources';
import { RoleChecklist } from './role-checklist';
import type { User } from './types';

const schema = z.object({ firstName: requiredText(80), lastName: requiredText(80), email, phone: optionalText(30), branch: optionalPick, department: optionalPick, roleIds: z.array(z.string()) });

export function UserForm({ user: u, open, onClose, onSaved }: { user: User | null; open: boolean; onClose: () => void; onSaved: (link?: MadeLink) => void }) {
  const inviteSchema = schema.refine((v) => u || v.roleIds.length > 0, { path: ['roleIds'], message: 'Choose at least one role.' });
  const form = useForm({ resolver: zodResolver(inviteSchema), defaultValues: { firstName: u?.firstName ?? '', lastName: u?.lastName ?? '', email: u?.email ?? '', phone: u?.phone ?? '', branch: u?.branch ?? null, department: u?.department ?? null, roleIds: [] as string[] } });
  const c = form.control;
  return (
    <FormDrawer
      open={open} onClose={onClose} form={form} title={u ? 'Edit account' : 'Invite a person'} description={u ? undefined : 'You get a link to copy and send them, so they can choose a password.'}
      saveLabel={u ? 'Save changes' : 'Create link'} success={u ? 'Account saved' : 'Account added'} fieldNames={{ branchId: 'branch', departmentId: 'department' }}
      onSave={async ({ branch, department, roleIds, ...v }) => {
        const body = { ...v, branchId: branch?.id ?? null, departmentId: department?.id ?? null };
        if (u) await api.patch(`/users/${u.id}`, body);
        onSaved(u ? undefined : (await api.post<{ link: MadeLink }>('/users', { ...body, roleIds })).link);
      }}
    >
      <TextField control={c} name="firstName" label="First name" required className="half" />
      <TextField control={c} name="lastName" label="Last name" required className="half" />
      <TextField control={c} name="email" label="Work email" type="email" hint={u ? undefined : 'They’ll use this to sign in.'} required className="half" />
      <TextField control={c} name="phone" label="Phone" type="tel" className="half" />
      <PickerField control={c} name="branch" label="Branch" source={recordSource('branches')} noneLabel="No branch" className="half" />
      <PickerField control={c} name="department" label="Department" source={recordSource('departments')} noneLabel="No department" className="half" />
      {!u && (
        <Controller control={c} name="roleIds" render={({ field, fieldState }) => (
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">Roles <span className="text-danger" title="Required">*</span></legend>
            <p className="mb-2 text-[13px] text-muted">Decides what they can see and do. You can only give access you have yourself.</p>
            <RoleChecklist value={field.value} onChange={field.onChange} />
            {fieldState.error && <p role="alert" className="mt-1 text-[13px] text-danger">{fieldState.error.message}</p>}
          </fieldset>
        )} />
      )}
    </FormDrawer>
  );
}
