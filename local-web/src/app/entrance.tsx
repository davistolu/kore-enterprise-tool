import { type ReactNode, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormError, showServerErrors } from '@kore/ui/components/forms/form-drawer';
import { TextField } from '@kore/ui/components/forms/fields';
import { Button } from '@kore/ui/components/ui/button';
import { email, requiredText } from '@kore/ui/lib/schemas';
import { api, ApiError } from '@kore/ui/services/api';
import type { Operator, State } from '@/types';

/** Set-up and sign-in share this page. The left side says which office this is. */
function Entrance({ state, title, intro, children }: { state: State; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[2fr_3fr]">
      <div className="flex flex-col justify-between bg-brand p-8 text-white max-lg:gap-8 lg:p-12">
        <span className="text-lg font-semibold">Korè <span className="font-normal opacity-80">Office</span></span>
        <div>
          <p className="text-3xl font-semibold tracking-tight">{state.office ?? 'New office server'}</p>
          <p className="mt-2 max-w-md opacity-85">Attendance, staff cards and doors for this office. It keeps working when the internet is down.</p>
        </div>
        <span className="text-[13px] opacity-75 max-lg:hidden">Version {state.version}</span>
      </div>
      <main className="flex items-center px-6 py-10 sm:px-12 lg:px-20">
        <div className="w-full max-w-md">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {intro && <p className="mt-1.5 text-muted">{intro}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </main>
    </div>
  );
}

export function SetUp({ state }: { state: State }) {
  const client = useQueryClient();
  const [error, setError] = useState('');
  const form = useForm({ resolver: zodResolver(z.object({ code: requiredText(20) })), defaultValues: { code: '' } });
  if (!state.setUpHere) return <Entrance state={state} title="This server isn’t ready yet" intro="Finish setting it up on the office computer itself, then come back here." >{null}</Entrance>;
  const submit = form.handleSubmit(async (v) => {
    setError('');
    try {
      const r = await api.post<{ name: string }>('/set-up/pair', v);
      toast.success(`Connected as ${r.name}`);
      await client.invalidateQueries({ queryKey: ['state'] });
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  return (
    <Entrance state={state} title="Connect this office" intro="In Korè Enterprise, open Office servers, add this office and type the code you are given.">
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError message={error} />
        <TextField control={form.control} name="code" label="Pairing code" placeholder="XXXX-XXXX-XXXX" autoComplete="off" autoFocus required />
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={form.formState.isSubmitting}>Connect</Button>
      </form>
    </Entrance>
  );
}

export function SignIn({ state }: { state: State }) {
  const client = useQueryClient();
  const [error, setError] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const form = useForm({ resolver: zodResolver(z.object({ email, password: z.string().min(1, 'This is required.'), code: z.string() })), defaultValues: { email: '', password: '', code: '' } });
  const submit = form.handleSubmit(async (v) => {
    setError('');
    try {
      const r = await api.post<{ operator: Operator; offline: boolean }>('/session', { ...v, code: v.code || null });
      if (r.offline) toast.info('Signed in without the internet. Everything is saved here and sent later.');
      client.setQueryData(['session'], r.operator);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'code_needed' && !needsCode) return setNeedsCode(true);
      setError(showServerErrors(e, form));
    }
  });
  return (
    <Entrance state={state} title="Sign in" intro={state.cloud === 'WAITING' ? 'Korè Enterprise can’t be reached. If you signed in here in the last 14 days, your password still works.' : 'Use your Korè Enterprise email and password.'}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormError message={error} />
        <TextField control={form.control} name="email" label="Email" type="email" autoComplete="username" autoFocus required />
        <TextField control={form.control} name="password" label="Password" type="password" autoComplete="current-password" required />
        {needsCode && <TextField control={form.control} name="code" label="Code from your authenticator app" inputMode="numeric" autoComplete="one-time-code" autoFocus required />}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={form.formState.isSubmitting}>Sign in</Button>
      </form>
    </Entrance>
  );
}
