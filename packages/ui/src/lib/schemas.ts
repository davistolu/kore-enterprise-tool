import { z } from 'zod';

/** Shared field rules. They match the API, which checks everything again. */
export const requiredText = (max = 120) => z.string().trim().min(1, 'This is required.').max(max, `Use ${max} characters or fewer.`);
export const optionalText = (max = 200) => z.string().trim().max(max, `Use ${max} characters or fewer.`);
const tidyAmount = (v: string) => v.replace(/[\s,₦]/g, '');
const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
/** Kept as text while typing. Send `toNumber(value)` to the API. */
export const amount = z.string().overwrite(tidyAmount).refine((v) => AMOUNT.test(v), 'Enter an amount, like 25000.');
export const optionalAmount = z.string().overwrite(tidyAmount).refine((v) => !v || AMOUNT.test(v), 'Enter an amount, like 25000.');
export const wholeNumber = (min: number, max: number) => z.string().trim().refine((v) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max, `Enter a number from ${min} to ${max.toLocaleString('en-NG')}.`);
export const optionalWhole = (max: number) => z.string().trim().refine((v) => !v || (/^\d+$/.test(v) && Number(v) <= max), 'Enter a whole number.');
export const quantity = z.string().overwrite(tidyAmount).refine((v) => /^\d{1,8}(\.\d{1,2})?$/.test(v), 'Enter a number.');
export const chosenDay = z.string('Choose a date.').min(1, 'Choose a date.');
export const optionalDay = z.string().nullish();
export const toNumber = (v: string | null | undefined) => (v ? Number(v) : null);
export const email = z.string().trim().min(1, 'This is required.').pipe(z.email('Enter a valid email address.'));
export const optionalEmail = z.union([z.literal(''), z.email('Enter a valid email address.')]);
export const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, 'Use 2 to 20 letters, numbers or dashes.');
export const newPassword = z.string().min(12, 'Use at least 12 characters.').max(200);
const option = z.object({ id: z.string(), name: z.string(), detail: z.string().nullish() });
export const optionalPick = option.nullable();
export const requiredPick = option.nullable().refine((v) => v !== null, 'Choose one.');
