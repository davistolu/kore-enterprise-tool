import { type ReactNode, useState } from 'react';
import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';
import { toast } from 'sonner';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { Button } from '@kore/ui/components/ui/button';
import { Drawer } from '@kore/ui/components/ui/overlay';
import { ApiError } from '@kore/ui/services/api';

/** Puts the server's field messages next to the fields. Returns the message to show at the top, if any. */
export function showServerErrors<T extends FieldValues>(error: unknown, form: UseFormReturn<T>, names: Record<string, string> = {}): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  const known = Object.keys(form.getValues());
  let unplaced = false;
  for (const [field, message] of Object.entries(error.fields)) {
    const name = names[field] ?? field;
    if (known.includes(name)) form.setError(name as FieldPath<T>, { message });
    else unplaced = true;
  }
  return Object.keys(error.fields).length && !unplaced ? '' : error.message;
}

export const FormError = ({ message }: { message?: string }) => (message ? <p role="alert" className="mb-4 rounded-md bg-danger-wash px-3 py-2 text-danger">{message}</p> : null);

interface Props<T extends FieldValues> {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  form: UseFormReturn<T>;
  /** Saves the values. Throwing keeps the drawer open and shows what went wrong. */
  onSave: (values: T) => Promise<unknown>;
  saveLabel: string;
  success: string;
  /** API field name to form field name, where they differ. */
  fieldNames?: Record<string, string>;
  children: ReactNode;
}

export function FormDrawer<T extends FieldValues>({ open, onClose, title, description, form, onSave, saveLabel, success, fieldNames, children }: Props<T>) {
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const { isSubmitting, isDirty } = form.formState;

  const close = () => {
    setError('');
    setLeaving(false);
    onClose();
  };
  const submit = form.handleSubmit(async (values) => {
    setError('');
    try {
      await onSave(values);
      toast.success(success);
      close();
    } catch (e) {
      setError(showServerErrors(e, form, fieldNames));
    }
  });

  return (
    <>
      <Drawer
        open={open} title={title} description={description}
        onOpenChange={(next) => {
          if (next || isSubmitting) return;
          if (isDirty) setLeaving(true);
          else close();
        }}
        footer={
          <>
            <Button onClick={() => (isDirty ? setLeaving(true) : close())} disabled={isSubmitting}>Cancel</Button>
            <Button variant="primary" type="submit" form="drawer-form" loading={isSubmitting}>{saveLabel}</Button>
          </>
        }
      >
        <form id="drawer-form" onSubmit={submit} noValidate>
          <FormError message={error} />
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:col-span-full sm:[&>.half]:col-span-1">{children}</div>
        </form>
      </Drawer>
      <ConfirmDialog open={leaving} onOpenChange={setLeaving} title="Leave without saving?" body="What you typed here will be lost." confirmLabel="Leave" danger onConfirm={async () => close()} />
    </>
  );
}
