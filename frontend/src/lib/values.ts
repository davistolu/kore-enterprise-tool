import type { Option } from '@kore/ui/components/ui/picker';

/** Turning form values into what the API takes. */
export const idOf = (o: Option | null | undefined) => o?.id ?? null;
export const textOrNull = (v: string | null | undefined) => v?.trim() || null;
export const optionOf = (r: { id: string; name: string } | null | undefined): Option | null => (r ? { id: r.id, name: r.name } : null);
/** Today by the office clock, which is Lagos time for every office. */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
export const labels = (map: Record<string, string | { label: string }>) => Object.entries(map).map(([value, l]) => ({ value, label: typeof l === 'string' ? l : l.label }));
