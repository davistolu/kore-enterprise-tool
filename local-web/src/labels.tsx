import { type CloudState, type DayStatus, DEVICE_STATES, type DeviceState, type Punch } from '@kore/contracts';
import { Badge, type Tone } from '@kore/ui/components/ui/display';
import type { CardRow, PrintJob } from '@/types';

export const PUNCH_LABEL: Record<Punch, string> = { IN: 'Checked in', OUT: 'Checked out', BREAK_START: 'Started a break', BREAK_END: 'Ended a break' };
export const DAY_STATUS: Record<DayStatus, { label: string; tone: Tone }> = {
  WORKING: { label: 'At work', tone: 'success' }, PRESENT: { label: 'Present', tone: 'success' }, LATE: { label: 'Late', tone: 'warning' }, ABSENT: { label: 'Absent', tone: 'danger' },
  NOT_CHECKED_OUT: { label: 'No check-out', tone: 'warning' }, EXPECTED: { label: 'Expected', tone: 'neutral' }, DAY_OFF: { label: 'Day off', tone: 'neutral' }, ON_LEAVE: { label: 'On leave', tone: 'info' }, HOLIDAY: { label: 'Holiday', tone: 'neutral' },
};
export const CLOUD: Record<CloudState, { label: string; tone: Tone }> = {
  CONNECTED: { label: 'Connected', tone: 'success' }, CONNECTING: { label: 'Connecting', tone: 'info' }, WAITING: { label: 'Offline', tone: 'warning' }, REFUSED: { label: 'Not allowed to connect', tone: 'danger' }, STOPPED: { label: 'Not connected', tone: 'neutral' },
};
export const PURPOSES: Record<string, string> = { NONE: 'Not set up', ATTENDANCE: 'Check in and out', BREAK: 'Start and end breaks', REGISTRATION: 'Registering cards', DOOR: 'Doors', PRINTING: 'Printing ID cards' };
export const CARD_STATE: Record<CardRow['state'], { label: string; tone: Tone }> = { ACTIVE: { label: 'Working', tone: 'success' }, SUSPENDED: { label: 'Suspended', tone: 'warning' }, REVOKED: { label: 'Cancelled', tone: 'neutral' }, BLOCKED_HERE: { label: 'Blocked', tone: 'danger' } };
export const EVENT_NAMES: Record<string, string> = { 'attendance.recorded': 'Attendance', 'card.registered': 'Card given out', 'card.blocked': 'Card blocked', 'log.written': 'Log entry', 'device.changed': 'Device change', 'access.decided': 'Door used', 'door.changed': 'Door change', 'controller.updated': 'Door controller updated', 'print.changed': 'Printing' };
export const DOOR_MODE: Record<'NORMAL' | 'LOCKED' | 'OPEN', { label: string; tone: Tone }> = { NORMAL: { label: 'Cards decide', tone: 'success' }, LOCKED: { label: 'Locked down', tone: 'danger' }, OPEN: { label: 'Open to everyone', tone: 'warning' } };
export const DOOR_STATE: Record<string, { label: string; tone: Tone }> = {
  OPENED: { label: 'Opened', tone: 'neutral' }, CLOSED: { label: 'Closed', tone: 'neutral' }, FORCED: { label: 'Forced open', tone: 'danger' }, HELD_OPEN: { label: 'Held open', tone: 'warning' }, UNLOCKED: { label: 'Unlocked', tone: 'neutral' },
  LOCKED_DOWN: { label: 'Locked down', tone: 'danger' }, EMERGENCY_OPEN: { label: 'Opened to everyone', tone: 'warning' }, NORMAL: { label: 'Back to normal', tone: 'success' },
};
export const PRINT_STATE: Record<PrintJob['state'], { label: string; tone: Tone }> = { WAITING: { label: 'Waiting', tone: 'warning' }, PRINTING: { label: 'Printing', tone: 'info' }, COMPLETED: { label: 'Printed', tone: 'success' }, FAILED: { label: 'Didn’t print', tone: 'danger' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' } };
const DEVICE_TONE: Record<DeviceState, Tone> = { READY: 'success', BUSY: 'info', OFFLINE: 'neutral', ERROR: 'danger' };

export const Simulated = () => <Badge tone="info">Simulated</Badge>;
export const DeviceStateBadge = ({ state }: { state: DeviceState }) => <Badge tone={DEVICE_TONE[state]}>{DEVICE_STATES[state]}</Badge>;
