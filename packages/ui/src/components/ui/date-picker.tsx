import { useState } from 'react';
import { format, parse } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import { cn } from '@kore/ui/lib/cn';
import { fieldStyles } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './menu';

const ISO = 'yyyy-MM-dd';

interface Props {
  id?: string;
  /** YYYY-MM-DD, or empty. */
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  placeholder?: string;
  min?: string;
  max?: string;
  invalid?: boolean;
  className?: string;
  'aria-label'?: string;
}

export function DatePicker({ id, value, onChange, placeholder = 'Choose a date', min, max, invalid, className, ...aria }: Props) {
  const [open, setOpen] = useState(false);
  const toDate = (v?: string | null) => (v ? parse(v, ISO, new Date()) : undefined);
  const selected = toDate(value);
  return (
    <div className={cn('relative', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger id={id} aria-invalid={invalid} aria-label={aria['aria-label']} className={cn(fieldStyles, 'flex h-9 items-center gap-2 pr-8 text-left', !selected && 'text-muted')}>
          <CalendarDays className="size-4 shrink-0 text-muted" />
          <span className="truncate">{selected ? format(selected, 'd MMM yyyy') : placeholder}</span>
        </PopoverTrigger>
        <PopoverContent align="start" className="p-3">
          <DayPicker
            mode="single" selected={selected} defaultMonth={selected ?? toDate(max)} captionLayout="dropdown" weekStartsOn={1}
            startMonth={toDate(min) ?? new Date(1940, 0)} endMonth={toDate(max) ?? new Date(new Date().getFullYear() + 10, 11)}
            disabled={[...(min ? [{ before: toDate(min)! }] : []), ...(max ? [{ after: toDate(max)! }] : [])]}
            onSelect={(d) => { onChange(d ? format(d, ISO) : null); setOpen(false); }}
            components={{ Chevron: ({ orientation }) => (orientation === 'left' ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />) }}
            classNames={{
              root: 'relative text-sm', month_caption: 'mb-2 flex h-8 items-center px-1', dropdowns: 'flex gap-2', dropdown_root: 'relative', dropdown: 'cursor-pointer rounded-sm border border-line bg-surface px-1.5 py-1 text-[13px]', caption_label: 'hidden',
              nav: 'absolute top-0 right-0 z-10 flex gap-1', button_previous: 'grid size-8 place-items-center rounded-md hover:bg-sunken disabled:opacity-40', button_next: 'grid size-8 place-items-center rounded-md hover:bg-sunken disabled:opacity-40',
              weekday: 'size-9 text-xs font-normal text-muted', day: 'p-0 text-center', day_button: 'size-9 rounded-md hover:bg-sunken', selected: '[&>button]:bg-brand [&>button]:text-white', today: 'font-semibold text-brand', outside: 'text-muted/50', disabled: 'opacity-35',
            }}
          />
        </PopoverContent>
      </Popover>
      {selected && (
        <button type="button" aria-label="Clear date" onClick={() => onChange(null)} className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-0.5 text-muted hover:text-ink">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
