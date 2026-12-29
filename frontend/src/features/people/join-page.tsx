import { useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { CircleCheck, ImageUp } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DateField, TextAreaField, TextField } from '@kore/ui/components/forms/fields';
import { FormError, showServerErrors } from '@kore/ui/components/forms/form-drawer';
import { Button } from '@kore/ui/components/ui/button';
import { Skeleton } from '@kore/ui/components/ui/display';
import { email, requiredText } from '@kore/ui/lib/schemas';
import { api, ApiError } from '@kore/ui/services/api';
import { day } from '@kore/ui/utils/format';
import { Heading, useLinkToken } from '@/features/auth/pages';
import { Cropper, openPicture, photoToSend, type Picture } from './photo';

interface Person { firstName: string; lastName: string; company: string; position: string | null; department: string; branch: string; startDate: string; hasPhoto: boolean }
type Crop = { left: number; top: number; size: number };

const phone = requiredText(30).min(6, 'Enter the full number.');
const schema = z.object({ personalPhone: phone, personalEmail: email, dateOfBirth: z.string().min(1, 'Choose a date.'), address: requiredText(250).min(5, 'Enter your full address.'), nextOfKinName: requiredText(120), nextOfKinPhone: phone, nextOfKinRelation: requiredText(40) });

/** Opened from a private link. Works on a phone and needs no account. */
export function JoinPage() {
  const token = useLinkToken();
  const input = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState<Picture | null>(null);
  const [photo, setPhoto] = useState<{ picture: Picture; crop: Crop } | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const link = useQuery({ queryKey: ['join', token], queryFn: () => api.post<Person>('/join/check', { token }), enabled: Boolean(token), staleTime: Infinity, gcTime: 0, retry: false });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { personalPhone: '', personalEmail: '', dateOfBirth: '', address: '', nextOfKinName: '', nextOfKinPhone: '', nextOfKinRelation: '' } });
  const c = form.control;

  if (token && link.isPending) return <div className="space-y-4" role="status" aria-label="Loading"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-full" /><Skeleton className="mt-6 h-10" /><Skeleton className="h-10" /></div>;
  if (!link.data) {
    const gone = !token || (link.error instanceof ApiError && link.error.status === 410);
    return <div><Heading title={gone ? 'This link no longer works' : 'We couldn’t check your link'}>{gone ? 'It may have expired or already been used. Ask Human Resources for a new one.' : link.error?.message}</Heading>{!gone && <Button onClick={() => void link.refetch()}>Try again</Button>}</div>;
  }
  const p = link.data;
  if (done) return <div><CircleCheck className="mb-4 size-7 text-success" /><Heading title={`Thank you, ${p.firstName}`}>Your details are saved and {p.company} has been told. You can close this page.</Heading></div>;

  const submit = form.handleSubmit(async (v) => {
    setError('');
    const body = new FormData();
    for (const [k, x] of Object.entries({ token, ...v, ...photo?.crop })) body.append(k, String(x));
    try {
      if (photo) body.append('photo', await photoToSend(photo.picture, photo.crop.size));
      await api.post('/join', body);
      setDone(true);
      window.scrollTo(0, 0);
    } catch (e) {
      setError(showServerErrors(e, form) || 'Please check the highlighted answers.');
    }
  });
  const choose = (file: File | undefined) => {
    setPhotoError('');
    if (file) openPicture(file).then(setPicking, (e: Error) => setPhotoError(e.message));
  };
  return (
    <form onSubmit={submit} noValidate>
      <Heading title={`Welcome, ${p.firstName}`}>{p.company} needs a few details before you start on {day(p.startDate)}.</Heading>
      <p className="mb-6 border-l-2 border-gold pl-3 text-ink-soft">{[p.position, p.department, p.branch].filter(Boolean).join(', ')}</p>
      <FormError message={error} />
      <h2 className="mb-3 text-[15px] font-semibold">About you</h2>
      <div className="grid gap-4 sm:grid-cols-2 [&>*]:col-span-full sm:[&>.half]:col-span-1">
        <TextField control={c} name="personalPhone" label="Phone number" type="tel" autoComplete="tel" required className="half" />
        <DateField control={c} name="dateOfBirth" label="Date of birth" required className="half" max={format(new Date(), 'yyyy-MM-dd')} />
        <TextField control={c} name="personalEmail" label="Personal email" type="email" autoComplete="email" required />
        <TextAreaField control={c} name="address" label="Home address" rows={2} maxLength={250} required />
      </div>
      <h2 className="mt-7 mb-3 text-[15px] font-semibold">Who should we call in an emergency?</h2>
      <div className="grid gap-4 sm:grid-cols-2 [&>*]:col-span-full sm:[&>.half]:col-span-1">
        <TextField control={c} name="nextOfKinName" label="Their name" required />
        <TextField control={c} name="nextOfKinPhone" label="Their phone number" type="tel" required className="half" />
        <TextField control={c} name="nextOfKinRelation" label="Relationship to you" placeholder="Such as sister" required className="half" />
      </div>
      <h2 className="mt-7 mb-3 text-[15px] font-semibold">Passport photo</h2>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Passport photo" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="flex items-center gap-4">
        {photo && <img src={photo.picture.url} alt="Your photo" className="h-28 w-22 rounded-md border border-line object-cover" />}
        <div className="space-y-2">
          <p className="text-[13px] text-muted">{p.hasPhoto && !photo ? 'We already have one. Add another only if you want to replace it.' : 'A clear picture of your face on a plain background. It goes on your ID card.'}</p>
          <Button icon={<ImageUp />} onClick={() => input.current?.click()}>{photo ? 'Choose another' : 'Add photo'}</Button>
          {photoError && <p role="alert" className="text-[13px] text-danger">{photoError}</p>}
        </div>
      </div>
      <Button type="submit" variant="primary" size="lg" className="mt-8 w-full" loading={form.formState.isSubmitting}>Send my details</Button>
      <p className="mt-3 text-[13px] text-muted">Only Human Resources can see these. You can send this form once.</p>
      {picking && <Cropper key={picking.url} picture={picking} name={p.firstName} onSave={async (crop) => { setPhoto({ picture: picking, crop }); setPicking(null); }} onClose={() => setPicking(null)} />}
    </form>
  );
}
