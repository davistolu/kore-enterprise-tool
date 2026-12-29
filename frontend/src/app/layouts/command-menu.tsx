import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { Dialog as RDialog } from 'radix-ui';
import { Skeleton } from '@kore/ui/components/ui/display';
import { useDebounced } from '@kore/ui/hooks/use-debounced';
import { useCan } from '@/hooks/use-session';
import { NAVIGATION, QUICK_ACTIONS } from '@/lib/navigation';
import { api } from '@kore/ui/services/api';

interface Hit {
  type: string;
  id: string;
  title: string;
  detail: string | null;
  link: string;
}

const row = 'flex cursor-pointer items-center justify-between gap-4 rounded-md px-3 py-2 data-[selected=true]:bg-sunken';
const group = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted';

/** Search for records, pages and actions from anywhere. Ctrl K or Cmd K. */
export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const term = useDebounced(text.trim(), 200);
  const can = useCan();
  const navigate = useNavigate();
  const hits = useQuery({ queryKey: ['search', term], queryFn: () => api.get<Hit[]>('/search', { q: term }), enabled: open && term.length >= 2, placeholderData: keepPreviousData });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (to: string) => {
    setOpen(false);
    setText('');
    void navigate(to);
  };
  const matches = (label: string) => label.toLowerCase().includes(text.trim().toLowerCase());
  const pages = NAVIGATION.flatMap((g) => g.items).filter((i) => (!i.permission || can(i.permission)) && matches(i.label));
  const actions = QUICK_ACTIONS.filter((a) => can(a.permission) && matches(a.label));
  const results = term.length >= 2 ? (hits.data ?? []) : [];
  const types = [...new Set(results.map((h) => h.type))];

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex h-9 items-center gap-2.5 rounded-md border border-line-strong bg-surface px-3 text-muted transition-colors hover:border-muted/60 max-sm:border-0 max-sm:px-2 sm:w-52 xl:w-72">
        <Search className="size-4" />
        <span className="flex-1 text-left max-sm:sr-only">Search</span>
        <kbd className="font-sans text-xs max-lg:hidden">Ctrl K</kbd>
      </button>
      <RDialog.Root open={open} onOpenChange={setOpen}>
        <RDialog.Portal>
          <RDialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
          <RDialog.Content aria-describedby={undefined} className="fixed top-[12vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 overflow-hidden rounded-lg bg-surface shadow-pop outline-none">
            <RDialog.Title className="sr-only">Search Korè Enterprise</RDialog.Title>
            <Command shouldFilter={false} loop>
              <div className="flex items-center gap-3 border-b border-line px-4">
                <Search className="size-4 text-muted" />
                <Command.Input value={text} onValueChange={setText} placeholder="Search people, departments, pages and more" className="h-12 flex-1 text-[15px] outline-none" />
              </div>
              <Command.List className="max-h-[55vh] overflow-y-auto p-1.5">
                {hits.isFetching && !results.length && <div className="space-y-2 p-3"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /></div>}
                {hits.isError && <p className="p-3 text-danger">Search isn’t working right now. You can still open pages below.</p>}
                {types.map((type) => (
                  <Command.Group key={type} heading={type} className={group}>
                    {results.filter((h) => h.type === type).map((h) => (
                      <Command.Item key={h.id} value={`${h.type}-${h.id}`} onSelect={() => go(h.link)} className={row}><span className="truncate">{h.title}</span><span className="truncate text-[13px] text-muted">{h.detail}</span></Command.Item>
                    ))}
                  </Command.Group>
                ))}
                {actions.length > 0 && <Command.Group heading="Add new" className={group}>{actions.map((a) => <Command.Item key={a.to} value={a.to} onSelect={() => go(a.to)} className={row}>{a.label}</Command.Item>)}</Command.Group>}
                {pages.length > 0 && <Command.Group heading="Pages" className={group}>{pages.map((p) => <Command.Item key={p.to} value={p.to} onSelect={() => go(p.to)} className={row}>{p.label}</Command.Item>)}</Command.Group>}
                {!hits.isFetching && !results.length && !pages.length && !actions.length && <p className="px-3 py-8 text-center text-muted">Nothing found for “{text}”.</p>}
              </Command.List>
            </Command>
          </RDialog.Content>
        </RDialog.Portal>
      </RDialog.Root>
    </>
  );
}
