import type { AccessWindow, Refusal } from '@kore/contracts';
import { dayList } from '@kore/ui/components/forms/day-picker';
import type { Tone } from '@kore/ui/components/ui/display';
import type { RecordStatus, Ref } from '@/types/api';

export type DoorMode = 'NORMAL' | 'LOCKED' | 'OPEN';
export interface Door {
  id: string; name: string; code: string; status: RecordStatus; branch: Ref; location: Ref | null; zones: Ref[];
  needs: 'BASIC' | 'STRONG'; mode: DoorMode; modeReason: string | null; modeBy: string | null; modeAt: string | null; state: string | null; stateAt: string | null; controllerDoor: number;
  controller: { id: string; name: string; state: string; simulated: boolean; listOk: boolean | null; listDetail: string | null; listAt: string | null; listEntries: number | null } | null;
}
export interface Zone { id: string; name: string; code: string; status: RecordStatus; branch: Ref; doors: Ref[]; _count: { rules: number } }
export interface Hours { id: string; name: string; code: string; status: RecordStatus; windows: AccessWindow[]; _count: { rules: number } }
export interface Rule {
  id: string; employee: { id: string; firstName: string; lastName: string; staffNumber: string } | null; department: Ref | null; door: (Ref & { branch: Ref }) | null; zone: (Ref & { branch: Ref }) | null; hours: Ref | null;
  validFrom: string | null; validUntil: string | null; note: string | null; createdBy: string; createdAt: string; endedAt: string | null; endedBy: string | null; endReason: string | null;
}
export interface DoorEvent {
  id: string; at: string; granted: boolean | null; reason: Refusal | null; state: string | null; uid: string | null; decidedBy: string | null; byName: string | null; note: string | null; simulated: boolean;
  door: Ref & { branch: Ref }; employee: { id: string; firstName: string; lastName: string; staffNumber: string } | null;
}

export const MODES: Record<DoorMode, { label: string; tone: Tone }> = { NORMAL: { label: 'Cards decide', tone: 'success' }, LOCKED: { label: 'Locked down', tone: 'danger' }, OPEN: { label: 'Open to everyone', tone: 'warning' } };
export const NEEDS = { BASIC: 'Any staff card', STRONG: 'Secure cards only' };
export const DOOR_STATES: Record<string, { label: string; tone: Tone }> = {
  OPENED: { label: 'Opened', tone: 'neutral' }, CLOSED: { label: 'Closed', tone: 'neutral' }, FORCED: { label: 'Forced open', tone: 'danger' }, HELD_OPEN: { label: 'Held open', tone: 'warning' }, UNLOCKED: { label: 'Unlocked', tone: 'neutral' },
  LOCKED_DOWN: { label: 'Locked down', tone: 'danger' }, EMERGENCY_OPEN: { label: 'Opened to everyone', tone: 'warning' }, NORMAL: { label: 'Back to normal', tone: 'success' },
};
export const windowText = (w: AccessWindow) => `${dayList(w.days)}, ${w.from} to ${w.to}${w.to < w.from ? ' the next day' : ''}`;
