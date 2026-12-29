import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { Button } from '@kore/ui/components/ui/button';
import { Skeleton } from '@kore/ui/components/ui/display';
import { Input } from '@kore/ui/components/ui/input';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { api } from '@kore/ui/services/api';
import { day } from '@kore/ui/utils/format';

export interface MadeLink {
  url: string;
  expiresAt: string;
}

function Link({ link: l }: { link: MadeLink }) {
  const box = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const copy = async () => {
    box.current?.select();
    try {
      await navigator.clipboard.writeText(l.url);
      setCopied('yes');
    } catch {
      // Some browsers only allow copying on secure addresses. The text is selected, so Ctrl+C works.
      setCopied('no');
    }
  };
  return (
    <>
      <div className="flex gap-2">
        <Input ref={box} readOnly value={l.url} aria-label="Link" onFocus={(e) => e.target.select()} className="font-mono text-[13px]" />
        <Button variant="primary" icon={copied === 'yes' ? <Check /> : <Copy />} onClick={() => void copy()}>{copied === 'yes' ? 'Copied' : 'Copy link'}</Button>
      </div>
      <p aria-live="polite" className="mt-2 text-[13px] text-muted">{copied === 'no' ? 'Your browser blocked copying. The link is selected, so press Ctrl+C.' : `Works once, until ${day(l.expiresAt)}. It isn’t shown again, but you can always make a new one.`}</p>
    </>
  );
}

/** Makes a private link when it opens and shows it for copying. Any earlier link for the same person stops working. */
export function LinkDialog({ open, onClose, title, body, source, link }: { open: boolean; onClose: () => void; title: string; body: string; source?: string; link?: MadeLink }) {
  // A query rather than an effect, so opening it never makes two links where the second cancels the first.
  const made = useQuery({ queryKey: ['made-link', source], queryFn: () => api.post<MadeLink>(`/${source}`), enabled: open && Boolean(source), staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false });
  const ready = link ?? made.data;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={title} description={body} className="max-w-xl" footer={<Button onClick={onClose}>Done</Button>}>
      {ready ? <Link link={ready} /> : made.error ? <ErrorState error={made.error} onRetry={() => void made.refetch()} /> : <Skeleton className="h-9" />}
    </Dialog>
  );
}
