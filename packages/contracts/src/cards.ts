/**
 * How far a card can be trusted. BASIC cards can be copied or imitated, because they prove nothing beyond
 * repeating a number. STRONG cards prove who they are with a secret that never leaves the card.
 */
export type Assurance = 'BASIC' | 'STRONG';

export const CARD_TECHNOLOGIES = {
  NTAG215: { label: 'NTAG215', assurance: 'BASIC', uidBytes: 7, writable: true, memoryBytes: 504 },
  DESFIRE_EV2: { label: 'MIFARE DESFire EV2', assurance: 'STRONG', uidBytes: 7, writable: false, memoryBytes: 0 },
  DESFIRE_EV3: { label: 'MIFARE DESFire EV3', assurance: 'STRONG', uidBytes: 7, writable: false, memoryBytes: 0 },
} as const satisfies Record<string, { label: string; assurance: Assurance; uidBytes: number; writable: boolean; memoryBytes: number }>;

export type CardTechnology = keyof typeof CARD_TECHNOLOGIES;
export const CARD_TECHNOLOGY_KEYS = Object.keys(CARD_TECHNOLOGIES) as [CardTechnology, ...CardTechnology[]];

export const BASIC_CARD_WARNING = 'This type of card can be copied. Use it for attendance and low-risk doors only.';

/** Card numbers are kept as capital hex with no separators. Returns null when it isn't one. */
export function normaliseUid(raw: string): string | null {
  const uid = raw.replace(/[\s:-]/g, '').toUpperCase();
  return /^([0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$/.test(uid) ? uid : null;
}

/** 04:A1:22:... for people to read. */
export const showUid = (uid: string) => uid.match(/../g)?.join(':') ?? uid;

/**
 * A strong card only counts as strong when the reader has checked its secret. A bare card number from any
 * card, however good, is BASIC.
 */
export const assuranceOf = (technology: CardTechnology, secretChecked: boolean): Assurance => (secretChecked ? CARD_TECHNOLOGIES[technology].assurance : 'BASIC');

export const meetsAssurance = (has: Assurance, needs: Assurance) => needs === 'BASIC' || has === 'STRONG';
