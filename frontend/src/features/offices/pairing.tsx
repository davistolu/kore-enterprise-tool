import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Copy } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { PickerField, TextField } from '@kore/ui/components/forms/fields';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { requiredPick, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { clockTime } from '@kore/ui/utils/format';
import { recordSource } from '@/services/record-sources';

export interface PairingCode { code: string; expiresAt: string }

export function PairingDialog({ pairing: p, onClose }: { pairing: PairingCode; onClose: () => void }) {
  const copy = () => void navigator.clipboard.writeText(p.code).then(() => toast.success('Code copied'), () => toast.error('Copying didn’t work. Write the code down instead.'));
  return (
    <Dialog open onOpenChange={onClose} title="Pairing code" description="Shown only once." footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <div className="flex items-center justify-between gap-3 rounded-md border border-line-strong bg-sunken px-4 py-3"><code className="font-sans text-2xl font-semibold tracking-wider tabular-nums">{p.code}</code><Button icon={<Copy />} onClick={copy}>Copy</Button></div>
      <ol className="mt-5 list-decimal space-y-2 pl-5 text-ink-soft">
        <li>Install the office server on the computer that will stay on at the office.</li>
        <li>On that computer, open the office screens in a browser.</li>
        <li>Type this code. It works once, until {clockTime(p.expiresAt)}.</li>
      </ol>
    </Dialog>
  );
}

export function AddOffice({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (p: PairingCode) => void }) {
  const form = useForm({ resolver: zodResolver(z.object({ name: requiredText(80), branch: requiredPick })), defaultValues: { name: '', branch: null } });
  return (
    <FormDrawer open={open} onClose={onClose} form={form} title="Add office server" description="One computer at each branch runs attendance, cards and doors. It keeps working when the internet is down." saveLabel="Add and get code" success="Office server added" fieldNames={{ branchId: 'branch' }} onSave={async (v) => onSaved(await api.post<PairingCode>('/offices', { name: v.name, branchId: (v.branch as { id: string } | null)?.id }))}>
      <PickerField control={form.control} name="branch" label="Branch" source={recordSource('branches')} required />
      <TextField control={form.control} name="name" label="Name" placeholder="Such as Lagos front office" required />
    </FormDrawer>
  );
}

export function useNewCode() {
  const [pairing, setPairing] = useState<PairingCode | null>(null);
  return { pairing, setPairing, dialog: pairing && <PairingDialog pairing={pairing} onClose={() => setPairing(null)} /> };
}
