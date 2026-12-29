import { type FormEvent, type ReactNode, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@kore/ui/components/ui/button';
import { Textarea } from '@kore/ui/components/ui/input';
import { Dialog } from '@kore/ui/components/ui/overlay';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Asks for a reason, which is kept in the audit log. */
  reasonLabel?: string;
  onConfirm: (reason: string) => Promise<unknown>;
  success?: string;
}

/** Stays open with the message if the action fails, so nothing fails silently. */
export function ConfirmDialog({ open, onOpenChange, title, body, confirmLabel, danger, reasonLabel, onConfirm, success }: Props) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const close = (next: boolean) => {
    if (busy) return;
    setError('');
    setReason('');
    onOpenChange(next);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (reasonLabel && reason.trim().length < 3) return setError('Please give a short reason.');
    setBusy(true);
    setError('');
    try {
      await onConfirm(reason.trim());
      if (success) toast.success(success);
      setReason('');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close} title={title} className="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <div className="text-ink-soft">{body}</div>
        {reasonLabel && (
          <label className="block">
            <span className="mb-1.5 block font-medium">{reasonLabel} <span className="text-danger">*</span></span>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
          </label>
        )}
        {error && <p role="alert" className="rounded-md bg-danger-wash px-3 py-2 text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={() => close(false)} disabled={busy}>Cancel</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={busy}>{confirmLabel}</Button>
        </div>
      </form>
    </Dialog>
  );
}
