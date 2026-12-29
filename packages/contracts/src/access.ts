import { type Assurance, meetsAssurance } from './cards';
import { localClock, localDay, weekday } from './time';

/** The rules a door controller applies on its own. The same code checks them in the cloud, the office and the simulator. */

export interface AccessWindow {
  /** 1 Monday to 7 Sunday. */
  days: number[];
  from: string;
  to: string;
}

/** What one card may open. This is the list a controller stores, so it can decide with no network at all. */
export interface AccessEntry {
  uid: string;
  doorId: string;
  /** Empty means any time. */
  windows: AccessWindow[];
  validFrom: string | null;
  validUntil: string | null;
}

export interface DoorRules {
  id: string;
  needs: Assurance;
  /** LOCKED ignores every card. OPEN lets everyone through, for an emergency. */
  mode: 'NORMAL' | 'LOCKED' | 'OPEN';
}

export const REFUSALS = {
  UNKNOWN_CARD: 'Card not known here',
  NOT_ALLOWED: 'Not allowed at this door',
  WRONG_TIME: 'Outside the allowed hours',
  EXPIRED: 'Access has ended or not started',
  WEAK_CARD: 'This door needs a more secure card',
  DOOR_LOCKED: 'Door is locked down',
} as const;
export type Refusal = keyof typeof REFUSALS;
export type AccessDecision = { granted: true; reason: null } | { granted: false; reason: Refusal };

const inWindow = (w: AccessWindow, day: number, clock: string) =>
  w.to > w.from
    ? w.days.includes(day) && clock >= w.from && clock < w.to
    : // Runs past midnight: the late part belongs to today, the early part to yesterday.
      (w.days.includes(day) && clock >= w.from) || (w.days.includes(day === 1 ? 7 : day - 1) && clock < w.to);

export function decideAccess(uid: string, assurance: Assurance, door: DoorRules, entries: AccessEntry[], at: Date, timeZone: string): AccessDecision {
  const no = (reason: Refusal): AccessDecision => ({ granted: false, reason });
  if (door.mode === 'OPEN') return { granted: true, reason: null };
  if (door.mode === 'LOCKED') return no('DOOR_LOCKED');
  const card = entries.filter((e) => e.uid === uid);
  if (!card.length) return no('UNKNOWN_CARD');
  if (!meetsAssurance(assurance, door.needs)) return no('WEAK_CARD');
  const here = card.filter((e) => e.doorId === door.id);
  if (!here.length) return no('NOT_ALLOWED');
  const now = at.toISOString();
  const current = here.filter((e) => (!e.validFrom || e.validFrom <= now) && (!e.validUntil || now < e.validUntil));
  if (!current.length) return no('EXPIRED');
  const day = weekday(localDay(at, timeZone));
  const clock = localClock(at, timeZone);
  return current.some((e) => !e.windows.length || e.windows.some((w) => inWindow(w, day, clock))) ? { granted: true, reason: null } : no('WRONG_TIME');
}
