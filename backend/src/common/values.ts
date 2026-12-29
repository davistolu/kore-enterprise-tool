import type { Db } from '../database/prisma.service';

/** Prisma's decimals as plain numbers. Amounts here stay far below the size where that could lose a kobo. */
export const num = (v: unknown) => Number(v ?? 0);
export const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
/** Adds money without the tiny errors of ordinary arithmetic. */
export const addUp = (list: unknown[]) => Math.round(list.reduce<number>((n, v) => n + Math.round(Number(v) * 100), 0)) / 100;
export const money2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const isoDay = (d: Date | null | undefined) => d?.toISOString().slice(0, 10) ?? null;
export const toDay = (s: string) => new Date(`${s}T00:00:00Z`);
export const dayOrNull = (s: string | null | undefined) => (s === undefined ? undefined : s ? toDay(s) : null);
export const nameOf = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
export const naira = (n: unknown) => `₦${Number(n).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The next running number, such as EXP-0012. The row is locked until the caller's transaction ends, so none is given twice. */
export async function nextNumber(tx: Db, organisationId: string, key: string): Promise<string> {
  const { last } = await tx.numberSeries.upsert({ where: { organisationId_key: { organisationId, key } }, create: { organisationId, key, last: 1 }, update: { last: { increment: 1 } } });
  return `${key}-${String(last).padStart(4, '0')}`;
}
