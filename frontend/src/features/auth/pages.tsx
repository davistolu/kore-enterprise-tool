import { type ReactNode, useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormError, showServerErrors } from '@kore/ui/components/forms/form-drawer';
import { TextField } from '@kore/ui/components/forms/fields';
import { Button, buttonStyles } from '@kore/ui/components/ui/button';
import { Skeleton } from '@kore/ui/components/ui/display';
import { SESSION_KEY, useSession } from '@/hooks/use-session';
import { email, newPassword } from '@kore/ui/lib/schemas';
import { api, ApiError } from '@kore/ui/services/api';

export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | Korè Enterprise`;
  }, [title]);
  return (
    <header className="mb-7">
      <h1 className="text-[28px] font-semibold tracking-tight">{title}</h1>
      {children && <p className="mt-1 text-[15px] text-muted">{children}</p>}
    </header>
  );
}

const signInSchema = z.object({ email, password: z.string().min(1, 'Enter your password.') });
const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') });

/** Only addresses inside this app are followed after signing in. */
const safePath = (from: unknown) => (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/');

export function SignInPage() {
  const { data: session } = useSession();
  const client = useQueryClient();
  const navigate = useNavigate();
  const from = safePath((useLocation().state as { from?: string } | null)?.from);
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [error, setError] = useState('');
  const form = useForm({ resolver: zodResolver(signInSchema), defaultValues: { email: '', password: '' } });
  const codeForm = useForm({ resolver: zodResolver(codeSchema), defaultValues: { code: '' } });

  if (session) return <Navigate to={from} replace />;

  const finish = async () => {
    await client.refetchQueries({ queryKey: SESSION_KEY });
    void navigate(from, { replace: true });
  };
  const submitPassword = form.handleSubmit(async (v) => {
    setError('');
    try {
      const { next } = await api.post<{ next: 'signed_in' | 'code' }>('/auth/sign-in', v);
      if (next === 'code') setStep('code');
      else await finish();
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  const submitCode = codeForm.handleSubmit(async (v) => {
    setError('');
    try {
      await api.post('/auth/sign-in/code', v);
      await finish();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      codeForm.reset();
    }
  });

  if (step === 'code') {
    return (
      <form onSubmit={submitCode} noValidate>
        <Heading title="Enter your code">Open your authenticator app and type the 6-digit code for Korè Enterprise.</Heading>
        <FormError message={error} />
        <TextField control={codeForm.control} name="code" label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus required />
        <Button type="submit" variant="primary" size="lg" className="mt-6 w-full" loading={codeForm.formState.isSubmitting}>Continue</Button>
        <Button variant="link" className="mt-5" onClick={() => { setStep('password'); setError(''); }}>Use a different account</Button>
      </form>
    );
  }
  return (
    <form onSubmit={submitPassword} noValidate>
      <Heading title="Sign in">Use your work email and password.</Heading>
      <FormError message={error} />
      <div className="space-y-4">
        <TextField control={form.control} name="email" label="Work email" type="email" autoComplete="username" autoFocus required />
        <TextField control={form.control} name="password" label="Password" type="password" autoComplete="current-password" required />
      </div>
      <Button type="submit" variant="primary" size="lg" className="mt-6 w-full" loading={form.formState.isSubmitting}>Sign in</Button>
      <Link to="/forgot-password" className="mt-5 inline-block font-medium text-brand hover:underline">Forgot your password?</Link>
    </form>
  );
}

const forgotSchema = z.object({ email });

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const options = useQuery({ queryKey: ['auth-options'], queryFn: () => api.get<{ email: boolean }>('/auth/options'), staleTime: Infinity });
  const form = useForm({ resolver: zodResolver(forgotSchema), defaultValues: { email: '' } });
  const back = <Link to="/sign-in" className="mt-5 inline-block font-medium text-brand hover:underline">Back to sign in</Link>;
  if (options.data?.email === false) return <div><Heading title="Forgot your password?">Ask Human Resources or IT for a new password link. They can make one from your account and send it to you.</Heading>{back}</div>;
  if (sentTo) {
    return (
      <div>
        <MailCheck className="mb-4 size-7 text-success" />
        <Heading title="Check your email">If {sentTo} has an account, a link to choose a new password is on its way. It works for 30 minutes.</Heading>
        {back}
      </div>
    );
  }
  const submit = form.handleSubmit(async (v) => {
    setError('');
    try {
      await api.post('/auth/forgot-password', v);
      setSentTo(v.email);
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  return (
    <form onSubmit={submit} noValidate>
      <Heading title="Forgot your password?">Enter your work email and we’ll send you a link to choose a new one.</Heading>
      <FormError message={error} />
      <TextField control={form.control} name="email" label="Work email" type="email" autoComplete="username" autoFocus required />
      <Button type="submit" variant="primary" size="lg" className="mt-6 w-full" loading={form.formState.isSubmitting}>Send link</Button>
      {back}
    </form>
  );
}

const passwordSchema = z.object({ password: newPassword, repeat: z.string() }).refine((v) => v.password === v.repeat, { path: ['repeat'], message: 'The two passwords don’t match.' });

/** The link's token is after the #, so it is never sent to a server log. It is removed from the address bar straight away. */
export function useLinkToken() {
  const [token] = useState(() => location.hash.slice(1));
  useEffect(() => {
    if (token) history.replaceState(history.state, '', location.pathname);
  }, [token]);
  return token;
}

function SetPassword({ endpoint, title, intro, done, expired }: { endpoint: '/auth/activate' | '/auth/reset-password'; title: string; intro: (email: string) => string; done: string; expired: ReactNode }) {
  const token = useLinkToken();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const link = useQuery({ queryKey: [endpoint, token], queryFn: () => api.post<{ firstName: string; email: string }>(`${endpoint}/check`, { token }), enabled: Boolean(token), staleTime: Infinity, gcTime: 0 });
  const form = useForm({ resolver: zodResolver(passwordSchema), defaultValues: { password: '', repeat: '' } });

  if (token && link.isPending) return <div className="space-y-4" role="status" aria-label="Loading"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-full" /><Skeleton className="mt-6 h-10" /><Skeleton className="h-10" /></div>;
  if (!link.data) {
    const gone = !token || (link.error instanceof ApiError && link.error.status === 410);
    return (
      <div>
        <Heading title={gone ? 'This link no longer works' : 'We couldn’t check your link'}>{gone ? 'It may have expired or already been used.' : link.error?.message}</Heading>
        {gone ? expired : <Button onClick={() => void link.refetch()}>Try again</Button>}
      </div>
    );
  }
  const submit = form.handleSubmit(async ({ password }) => {
    setError('');
    try {
      await api.post(endpoint, { token, password });
      toast.success(done);
      void navigate('/sign-in', { replace: true });
    } catch (e) {
      setError(showServerErrors(e, form));
    }
  });
  return (
    <form onSubmit={submit} noValidate>
      <Heading title={title}>{intro(link.data.email)}</Heading>
      <FormError message={error} />
      <div className="space-y-4">
        <TextField control={form.control} name="password" label="New password" type="password" autoComplete="new-password" hint="At least 12 characters. Three or four unrelated words work well." autoFocus required />
        <TextField control={form.control} name="repeat" label="Type it again" type="password" autoComplete="new-password" required />
      </div>
      <Button type="submit" variant="primary" size="lg" className="mt-6 w-full" loading={form.formState.isSubmitting}>Save password</Button>
    </form>
  );
}

export const ResetPasswordPage = () => (
  <SetPassword endpoint="/auth/reset-password" title="Choose a new password" intro={(e) => `For ${e}. You’ll be signed out on your other devices.`} done="Password changed. Sign in with your new password." expired={<Link to="/forgot-password" className={buttonStyles({ variant: 'primary' })}>Send a new link</Link>} />
);
export const ActivatePage = () => (
  <SetPassword endpoint="/auth/activate" title="Set up your account" intro={(e) => `Choose a password for ${e}.`} done="Your account is ready. Sign in to start." expired={<p>Ask the person who invited you for a new link.</p>} />
);
