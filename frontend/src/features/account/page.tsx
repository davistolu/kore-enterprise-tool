import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { DetailList } from '@kore/ui/components/data-display/details';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { TextField } from '@kore/ui/components/forms/fields';
import { FormError, showServerErrors } from '@kore/ui/components/forms/form-drawer';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Badge, Panel, Skeleton } from '@kore/ui/components/ui/display';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { SESSION_KEY, useMe } from '@/hooks/use-session';
import { newPassword, optionalText, requiredText } from '@kore/ui/lib/schemas';
import { api } from '@kore/ui/services/api';
import { ago, deviceName } from '@kore/ui/utils/format';

const profileSchema = z.object({ firstName: requiredText(80), lastName: requiredText(80), phone: optionalText(30) });

function Profile() {
  const me = useMe();
  const client = useQueryClient();
  const [error, setError] = useState('');
  const form = useForm({ resolver: zodResolver(profileSchema), values: { firstName: me.firstName, lastName: me.lastName, phone: me.phone ?? '' } });
  const save = form.handleSubmit(async (v) => {
    setError('');
    try {
      await api.patch('/auth/me', v);
      await client.invalidateQueries({ queryKey: SESSION_KEY });
      toast.success('Profile saved');
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  return (
    <Panel title="Your details">
      <form onSubmit={save} noValidate>
        <FormError message={error} />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField control={form.control} name="firstName" label="First name" autoComplete="given-name" required />
          <TextField control={form.control} name="lastName" label="Last name" autoComplete="family-name" required />
          <TextField control={form.control} name="phone" label="Phone" type="tel" autoComplete="tel" />
        </div>
        <Button type="submit" variant="primary" className="mt-4" disabled={!form.formState.isDirty} loading={form.formState.isSubmitting}>Save changes</Button>
      </form>
      <DetailList className="mt-6 border-t border-line pt-5" items={[['Email', me.email], ['Roles', me.roles.map((r) => r.name).join(', ')], ['Department', me.department?.name], ['Branch', me.branch?.name]]} />
      <p className="mt-4 text-[13px] text-muted">Your administrator can change your email, department, branch and roles.</p>
    </Panel>
  );
}

const passwordSchema = z.object({ currentPassword: z.string().min(1, 'Enter your current password.'), newPassword, repeat: z.string() }).refine((v) => v.newPassword === v.repeat, { path: ['repeat'], message: 'The two passwords don’t match.' });
const BLANK = { currentPassword: '', newPassword: '', repeat: '' };

function Password() {
  const client = useQueryClient();
  const [error, setError] = useState('');
  const form = useForm({ resolver: zodResolver(passwordSchema), defaultValues: BLANK });
  const save = form.handleSubmit(async ({ currentPassword, newPassword: next }) => {
    setError('');
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword: next });
      form.reset(BLANK);
      void client.invalidateQueries({ queryKey: ['my-sessions'] });
      toast.success('Password changed. Your other devices were signed out.');
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  return (
    <Panel title="Password">
      <form onSubmit={save} noValidate className="space-y-4">
        <FormError message={error} />
        <TextField control={form.control} name="currentPassword" label="Current password" type="password" autoComplete="current-password" required />
        <TextField control={form.control} name="newPassword" label="New password" type="password" autoComplete="new-password" hint="At least 12 characters. Three or four unrelated words work well." required />
        <TextField control={form.control} name="repeat" label="Type the new password again" type="password" autoComplete="new-password" required />
        <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>Change password</Button>
      </form>
    </Panel>
  );
}

const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') });
const confirmSchema = z.object({ password: z.string().min(1, 'Enter your password.') });

function TurnOn({ setup, onDone }: { setup: { secret: string; uri: string }; onDone: () => void }) {
  const [error, setError] = useState('');
  const form = useForm({ resolver: zodResolver(codeSchema), defaultValues: { code: '' } });
  const save = form.handleSubmit(async (v) => {
    setError('');
    try {
      await api.post('/auth/two-step/enable', v);
      onDone();
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <p>Scan this with an authenticator app such as Google Authenticator or Microsoft Authenticator.</p>
      <div className="flex flex-wrap items-center gap-5">
        <QRCodeSVG value={setup.uri} size={156} marginSize={2} fgColor="#194332" title="Setup code for your authenticator app" />
        <div className="min-w-40 flex-1 text-[13px]">
          <p className="text-muted">Can’t scan it? Type this key into the app:</p>
          <p className="mt-1 font-medium break-all">{setup.secret.match(/.{1,4}/g)?.join(' ')}</p>
        </div>
      </div>
      <FormError message={error} />
      <TextField control={form.control} name="code" label="Code from the app" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
      <div className="flex justify-end"><Button type="submit" variant="primary" loading={form.formState.isSubmitting}>Turn on</Button></div>
    </form>
  );
}

function TurnOff({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState('');
  const form = useForm({ resolver: zodResolver(confirmSchema), defaultValues: { password: '' } });
  const save = form.handleSubmit(async (v) => {
    setError('');
    try {
      await api.post('/auth/two-step/disable', v);
      onDone();
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <p>You’ll only need your password to sign in, which is less safe.</p>
      <FormError message={error} />
      <TextField control={form.control} name="password" label="Your password" type="password" autoComplete="current-password" autoFocus required />
      <div className="flex justify-end"><Button type="submit" variant="danger" loading={form.formState.isSubmitting}>Turn off</Button></div>
    </form>
  );
}

function TwoStep() {
  const me = useMe();
  const client = useQueryClient();
  const [open, setOpen] = useState<'on' | 'off' | null>(null);
  const setup = useMutation({ mutationFn: () => api.post<{ secret: string; uri: string }>('/auth/two-step/setup'), onSuccess: () => setOpen('on'), onError: (e) => toast.error(e.message) });
  const done = (message: string) => {
    setOpen(null);
    setup.reset();
    void client.invalidateQueries({ queryKey: SESSION_KEY });
    toast.success(message);
  };
  return (
    <Panel title="Two-step sign-in" action={<Badge tone={me.mfaEnabled ? 'success' : 'warning'}>{me.mfaEnabled ? 'On' : 'Off'}</Badge>}>
      <p className="text-ink-soft">{me.mfaEnabled ? 'We ask for a code from your phone each time you sign in.' : 'Add a code from your phone when you sign in, so a stolen password isn’t enough to get into your account.'}</p>
      {me.mfaEnabled ? <Button className="mt-4" onClick={() => setOpen('off')}>Turn off</Button> : <Button variant="primary" className="mt-4" loading={setup.isPending} onClick={() => setup.mutate()}>Turn on</Button>}
      <Dialog open={open === 'on'} onOpenChange={(o) => !o && setOpen(null)} title="Turn on two-step sign-in">{setup.data && <TurnOn setup={setup.data} onDone={() => done('Two-step sign-in is on')} />}</Dialog>
      <Dialog open={open === 'off'} onOpenChange={(o) => !o && setOpen(null)} title="Turn off two-step sign-in?" className="max-w-md"><TurnOff onDone={() => done('Two-step sign-in is off')} /></Dialog>
    </Panel>
  );
}

interface DeviceSession {
  id: string;
  ip: string | null;
  userAgent: string | null;
  lastSeenAt: string;
  current: boolean;
}

function Devices() {
  const client = useQueryClient();
  const sessions = useQuery({ queryKey: ['my-sessions'], queryFn: () => api.get<DeviceSession[]>('/auth/sessions') });
  const end = useMutation({
    mutationFn: (id: string) => api.delete(`/auth/sessions/${id}`),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ['my-sessions'] }); toast.success('That device was signed out'); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Panel title="Where you’re signed in" flush>
      {sessions.isPending && <div className="space-y-3 p-4"><Skeleton className="h-9" /><Skeleton className="h-9" /></div>}
      {sessions.isError && <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />}
      <ul className="divide-y divide-line">
        {sessions.data?.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="font-medium">{deviceName(s.userAgent)}</p>
              <p className="text-[13px] text-muted">{s.current ? 'Active now' : `Last used ${ago(s.lastSeenAt)}`}{s.ip && `, from ${s.ip.replace('::ffff:', '')}`}</p>
            </div>
            {s.current ? <Badge tone="success">This device</Badge> : <Button size="sm" loading={end.isPending && end.variables === s.id} onClick={() => end.mutate(s.id)}>Sign out</Button>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function AccountPage() {
  return (
    <Page title="My account" description="Your details and how you sign in.">
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="space-y-5"><Profile /><Devices /></div>
        <div className="space-y-5"><Password /><TwoStep /></div>
      </div>
    </Page>
  );
}
