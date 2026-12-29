import { Plus, Trash2 } from 'lucide-react';
import { type Control, type FieldPath, useFieldArray, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { TextField } from '@kore/ui/components/forms/fields';
import { Button } from '@kore/ui/components/ui/button';
import { amount, optionalText, quantity, requiredText } from '@kore/ui/lib/schemas';
import { money } from '@kore/ui/utils/format';

export const lineSchema = z.object({ name: requiredText(200), quantity, unit: optionalText(20), price: amount });
export type Line = { name: string; quantity: string; unit: string; price: string };
export interface WithLines { lines: Line[] }
export const emptyLine: Line = { name: '', quantity: '1', unit: '', price: '' };
export const toLines = (lines: { name: string; quantity: string; unit?: string; price: string }[]) => lines.map((l) => ({ name: l.name, quantity: Number(l.quantity), unit: l.unit?.trim() || null, price: Number(l.price) }));

/** Items with a quantity and price, and the total as it's typed. */
export function LineItems({ control }: { control: unknown }) {
  // Every form that uses this has a `lines` list; the rest of its fields don't matter here.
  const c = control as Control<WithLines>;
  const list = useFieldArray({ control: c, name: 'lines' });
  const lines = useWatch({ control: c, name: 'lines' });
  const total = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(String(l.price).replace(/[\s,₦]/g, '')) || 0), 0);
  const at = (i: number, k: keyof Line) => `lines.${i}.${k}` as FieldPath<WithLines>;
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-medium">Items</legend>
      <ul className="space-y-3">
        {list.fields.map((f, i) => (
          <li key={f.id} className="grid grid-cols-[1fr_1fr_1.4fr_auto] items-start gap-x-2 gap-y-2 border-b border-line pb-3">
            <TextField control={c} name={at(i, 'name')} label={`Item ${i + 1}`} required className="col-span-full" />
            <TextField control={c} name={at(i, 'quantity')} label="Quantity" inputMode="decimal" />
            <TextField control={c} name={at(i, 'unit')} label="Unit" placeholder="each" />
            <TextField control={c} name={at(i, 'price')} label="Price for one (₦)" inputMode="decimal" />
            <Button variant="ghost" size="icon" className="mt-6" aria-label={`Remove item ${i + 1}`} disabled={list.fields.length === 1} icon={<Trash2 />} onClick={() => list.remove(i)} />
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between">
        <Button size="sm" icon={<Plus />} onClick={() => list.append(emptyLine)}>Add item</Button>
        <p>Total <span className="ml-1 font-semibold tabular-nums">{money(Math.round(total * 100) / 100)}</span></p>
      </div>
    </fieldset>
  );
}

export interface ShownLine { id: string; name: string; quantity: number; unit: string | null; price: number; amount: number; received?: number }
export function LineTable({ lines, total, received }: { lines: ShownLine[]; total: number; received?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr className="border-b border-line bg-sunken text-left text-[13px] text-muted"><th className="px-4 py-2 font-medium">Item</th><th className="px-4 py-2 text-right font-medium">Quantity</th>{received && <th className="px-4 py-2 text-right font-medium">Delivered</th>}<th className="px-4 py-2 text-right font-medium">Price for one</th><th className="px-4 py-2 text-right font-medium">Amount</th></tr></thead>
        <tbody>{lines.map((l) => <tr key={l.id} className="border-b border-line"><td className="px-4 py-2.5">{l.name}</td><td className="px-4 py-2.5 text-right whitespace-nowrap">{l.quantity} {l.unit}</td>{received && <td className="px-4 py-2.5 text-right">{l.received}</td>}<td className="px-4 py-2.5 text-right">{money(l.price)}</td><td className="px-4 py-2.5 text-right">{money(l.amount)}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan={received ? 4 : 3} className="px-4 py-2.5 text-right text-muted">Total</td><td className="px-4 py-2.5 text-right font-semibold">{money(total)}</td></tr></tfoot>
      </table>
    </div>
  );
}
