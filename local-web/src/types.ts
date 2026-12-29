import type { Assurance, CloudState, CardTechnology, DayStatus, DeviceKind, DeviceState, LocalPermission, Punch, Refusal } from '@kore/contracts';

export interface State { paired: boolean; setUpHere: boolean; office: string | null; organisation: string | null; cloud: CloudState; version: string }
export interface Operator { id: string; name: string; email: string; permissions: LocalPermission[] }
export interface Person { id: string; name: string; staffNumber: string; department: string | null }
export interface DayPerson extends Person {
  shift: { name: string; start: string; end: string } | null;
  status: DayStatus;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
  inside: boolean;
  onBreak: boolean;
  simulated: boolean;
}
export interface Device { key: string; name: string; kind: DeviceKind; adapter: string; state: DeviceState; detail: string | null; simulated: boolean; purpose: string; location: string | null; enabled: boolean; known: boolean; changedAt: string }
export interface Bridge { online: boolean; version: string | null; paired: boolean }
export interface Sync { state: CloudState; detail?: string | null; lastSyncAt: string | null; oldestAt: string | null; refused: number }
export interface Overview {
  today: string;
  attendance: { people: number; here: number; late: number; absent: number; expected: number };
  sync: Sync & { waiting: number };
  bridge: Bridge;
  devices: Device[];
  emergency: { name: string; mode: 'LOCKED' | 'OPEN' }[];
  machine: { cpuPercent: number; memoryPercent: number; diskPercent: number | null };
  lastBackupAt: string | null;
}
export interface Recent { id: string; employee: Person; punch: Punch; at: string; method: 'CARD' | 'OPERATOR'; device: string | null; by: string | null; note: string | null; simulated: boolean }
export interface CardRef { id: string; state: string; technology: CardTechnology; confirmed: boolean; assurance: Assurance }
export interface Employee extends Person { position: string | null; status: string; startsOn: string; card: CardRef | null }
export interface OnReader { readId: string; uid: string; technology: CardTechnology | null; simulated: boolean; device: string; at: string; detail: string | null; holder: string | null }
export type Tap =
  | { kind: 'recorded'; employee: string; staffNumber: string; punch: Punch; at: string; device: string; simulated: boolean }
  | { kind: 'refused'; reason: string; employee: string | null; at: string; device: string; simulated: boolean };
export interface SyncPage { state: CloudState; detail: string | null; lastSyncAt: string | null; oldestAt: string | null; refused: number; count: number; waiting: { id: string; kind: string; at: string; tries: number; error: string | null; refused: number }[] }
export interface LogRow { n: number; at: string; level: 'INFO' | 'WARNING' | 'ERROR'; area: string; message: string; by_name: string | null }
export interface CardRow { id: string; uid: string; technology: CardTechnology; state: 'ACTIVE' | 'SUSPENDED' | 'REVOKED' | 'BLOCKED_HERE'; confirmed: boolean; reason: string | null; employee: Person | null }
export interface PrintJob { id: string; title: string; copies: number; state: 'WAITING' | 'PRINTING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'; detail: string | null; at: string; finishedAt: string | null; printer: { name: string; state: DeviceState; simulated: boolean } | null }
export interface Door {
  id: string; name: string; location: string | null; needs: Assurance; mode: 'NORMAL' | 'LOCKED' | 'OPEN'; modeReason: string | null; confirmed: boolean;
  last: { state: string; at: string } | null;
  controller: { key: string; name: string; state: DeviceState; simulated: boolean; list: { ok: boolean; detail: string | null; at: string; entries: number } | null } | null;
}
export type DoorEvent = { id: string; at: string; door: string; by: string | null; simulated: boolean } & ({ kind: 'tried'; granted: boolean; reason: Refusal | null; person: string | null } | { kind: 'door'; state: string; note: string | null });
