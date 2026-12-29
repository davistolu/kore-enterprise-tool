import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { TextField } from '@kore/ui/components/forms/fields';
import { FormError, showServerErrors } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Panel, Skeleton } from '@kore/ui/components/ui/display';
import { SESSION_KEY } from '@/hooks/use-session';
import { optionalEmail, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';

const schema = z.object({
  name: requiredText(), legalName: optionalText(160), email: optionalEmail, phone: optionalText(30), website: optionalText(200), address: optionalText(250), city: optionalText(80), country: requiredText(80),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter code, such as NGN.'), timezone: requiredText(60), supportEmail: optionalEmail,
});
type Values = z.infer<typeof schema>;
type Stored = { [K in keyof Values]: string | null };

function ProfileForm({ stored }: { stored: Stored }) {
  const client = useQueryClient();
  const [error, setError] = useState('');
  const values = Object.fromEntries(Object.keys(schema.shape).map((k) => [k, stored[k as keyof Values] ?? ''])) as Values;
  const form = useForm({ resolver: zodResolver(schema), values });
  const submit = form.handleSubmit(async (v) => {
    setError('');
    try {
      await api.patch('/organisation', v);
      await Promise.all([client.invalidateQueries({ queryKey: ['organisation'] }), client.invalidateQueries({ queryKey: SESSION_KEY })]);
      toast.success('Company profile saved');
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  const c = form.control;
  return (
    <form onSubmit={submit} noValidate>
      <FormError message={error} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Panel title="Identity"><div className="grid gap-4 sm:grid-cols-2">
          <TextField control={c} name="name" label="Name" hint="Shown across the app and in emails." required />
          <TextField control={c} name="legalName" label="Legal name" />
          <TextField control={c} name="website" label="Website" type="url" />
          <TextField control={c} name="email" label="General email" type="email" />
          <TextField control={c} name="phone" label="Phone" type="tel" />
          <TextField control={c} name="supportEmail" label="Staff support email" type="email" hint="Shown on the help page." />
        </div></Panel>
        <Panel title="Address and region"><div className="grid gap-4 sm:grid-cols-2">
          <TextField control={c} name="address" label="Street address" className="sm:col-span-2" />
          <TextField control={c} name="city" label="City" />
          <TextField control={c} name="country" label="Country" required />
          <TextField control={c} name="currency" label="Currency" maxLength={3} hint="A 3-letter code, such as NGN." required />
          <TextField control={c} name="timezone" label="Time zone" hint="Such as Africa/Lagos." required />
        </div></Panel>
      </div>
      <div className="mt-5 flex gap-2">
        <Button type="submit" variant="primary" disabled={!form.formState.isDirty} loading={form.formState.isSubmitting}>Save changes</Button>
        {form.formState.isDirty && <Button onClick={() => form.reset()}>Undo changes</Button>}
      </div>
    </form>
  );
}

export function CompanyProfilePage() {
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['organisation', 'profile'], queryFn: () => api.get<Stored>('/organisation') });
  return (
    <Page title="Company profile" description="Your organisation’s details, currency and time zone.">
      {isPending ? <div className="grid gap-5 xl:grid-cols-2"><Skeleton className="h-72 rounded-lg" /><Skeleton className="h-72 rounded-lg" /></div> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <ProfileForm stored={data} />}
    </Page>
  );
}
