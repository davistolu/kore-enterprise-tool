import { cn } from '@kore/ui/lib/cn';

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** 1 is Monday, 7 is Sunday. */
export const dayList = (days: number[]) => (days.join() === '1,2,3,4,5' ? 'Monday to Friday' : days.length === 7 ? 'Every day' : days.map((d) => DAYS[d - 1]).join(', '));

export function DayPicker({ label, value, onChange, error }: { label: string; value: number[]; onChange: (days: number[]) => void; error?: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium">{label} <span className="text-danger">*</span></legend>
      <div className="flex flex-wrap gap-1.5">
        {DAYS.map((d, i) => {
          const on = value.includes(i + 1);
          return <button key={d} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== i + 1) : [...value, i + 1].sort())} className={cn('h-9 w-14 rounded-md border text-sm', on ? 'border-brand bg-brand text-white' : 'border-line-strong bg-surface text-ink-soft hover:bg-sunken')}>{d}</button>;
        })}
      </div>
      {error && <p role="alert" className="mt-1 text-[13px] text-danger">{error}</p>}
    </fieldset>
  );
}
