import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Check, ChevronsUpDown } from 'lucide-react';
import { useDebounced } from '@kore/ui/hooks/use-debounced';
import { cn } from '@kore/ui/lib/cn';
import { Skeleton } from './display';
import { fieldStyles } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './menu';

export interface Option {
  id: string;
  name: string;
  detail?: string | null;
}

interface Props {
  id?: string;
  value: Option | null;
  onChange: (option: Option | null) => void;
  /** Cache key plus the search that fills the list. Searching happens on the server, so long lists work. */
  source: { key: string; load: (search: string) => Promise<Option[]> };
  placeholder?: string;
  noneLabel?: string;
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

export function Picker({ id, value, onChange, source, placeholder = 'Choose', noneLabel, invalid, disabled, className, ...aria }: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 250);
  const { data, isPending, isError, isPlaceholderData } = useQuery({ queryKey: ['options', source.key, term], queryFn: () => source.load(term), enabled: open, placeholderData: keepPreviousData });
  // Enter picks the first match, but never one left over from the search before.
  const [marked, setMarked] = useState('');
  const choices = [...(noneLabel && !term ? ['none'] : []), ...(data ?? []).map((o) => o.id)];
  const current = search.trim() !== term || isPlaceholderData ? '' : choices.includes(marked) ? marked : (choices[0] ?? '');
  const choose = (o: Option | null) => {
    onChange(o);
    setOpen(false);
    setSearch('');
  };
  const item = 'flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-sm data-[selected=true]:bg-sunken';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger id={id} disabled={disabled} aria-invalid={invalid} aria-label={aria['aria-label']} className={cn(fieldStyles, 'flex h-9 items-center justify-between gap-2 text-left', className)}>
        <span className={cn('truncate', !value && 'text-muted')}>{value?.name ?? placeholder}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[max(var(--radix-popover-trigger-width),16rem)]">
        <Command shouldFilter={false} value={current} onValueChange={setMarked}>
          <Command.Input value={search} onValueChange={setSearch} placeholder="Type to search" className="h-10 w-full border-b border-line px-3 text-sm outline-none" />
          <Command.List className="max-h-64 overflow-y-auto p-1">
            {isPending && <div className="space-y-2 p-2">{[80, 60, 70].map((w) => <Skeleton key={w} className="h-4" />)}</div>}
            {isError && <p className="p-3 text-[13px] text-danger">Couldn’t load the list. Close it and try again.</p>}
            {noneLabel && !term && <Command.Item value="none" onSelect={() => choose(null)} className={cn(item, 'text-muted')}>{noneLabel}</Command.Item>}
            {data?.map((o) => (
              <Command.Item key={o.id} value={o.id} onSelect={() => choose(o)} className={item}>
                <span className="min-w-0">
                  <span className="block truncate">{o.name}</span>
                  {o.detail && <span className="block truncate text-xs text-muted">{o.detail}</span>}
                </span>
                {o.id === value?.id && <Check className="size-4 shrink-0 text-brand" />}
              </Command.Item>
            ))}
            {data?.length === 0 && <p className="p-3 text-[13px] text-muted">Nothing matches “{term}”.</p>}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
