import type { OfficeCommandName, OfficeHealth } from '@kore/contracts';
import type { Ref } from '@/types/api';

export interface Office {
  id: string;
  name: string;
  status: 'WAITING' | 'ACTIVE' | 'REVOKED';
  online: boolean;
  upToDate: boolean;
  changesWaiting: number;
  devices: number;
  problems: number;
  hostName: string | null;
  version: string | null;
  pairedAt: string | null;
  revokedAt: string | null;
  lastSeenAt: string | null;
  lastEventAt: string | null;
  appliedAt: string | null;
  keyChangedAt: string | null;
  pairingExpiresAt: string | null;
  createdAt: string;
  branch: Ref;
  health: OfficeHealth | null;
  /** Written to follow the office's name: "can't be reached". */
  alerts: { key: string; text: string; since: string }[];
}
export interface Device {
  id: string;
  key: string;
  name: string;
  kind: 'READER' | 'PRINTER' | 'CONTROLLER' | 'TERMINAL';
  adapter: string;
  simulated: boolean;
  state: 'READY' | 'BUSY' | 'OFFLINE' | 'ERROR';
  detail: string | null;
  stateAt: string;
  purpose: keyof typeof PURPOSES;
  enabled: boolean;
  location: Ref | null;
}
export const PURPOSES = { NONE: 'Not used', ATTENDANCE: 'Check in and out', BREAK: 'Start and end breaks', REGISTRATION: 'Registering cards', DOOR: 'Doors', PRINTING: 'Printing ID cards' } as const;
export const FITS: Record<Device['kind'], (keyof typeof PURPOSES)[]> = { READER: ['NONE', 'ATTENDANCE', 'BREAK', 'REGISTRATION'], TERMINAL: ['NONE', 'ATTENDANCE', 'BREAK'], PRINTER: ['NONE', 'PRINTING'], CONTROLLER: ['NONE', 'DOOR'] };
export interface Command { id: string; name: OfficeCommandName; status: 'QUEUED' | 'DONE' | 'FAILED' | 'EXPIRED'; detail: string | null; requestedBy: string; createdAt: string }
export interface Problem { id: string; kind: string; occurredAt: string; receivedAt: string; problem: string; status: 'PROBLEM' | 'RESOLVED'; resolution: string | null; resolvedBy: string | null; data: Record<string, unknown> }
export interface LogLine { id: string; occurredAt: string; data: { level: 'INFO' | 'WARNING' | 'ERROR'; area: string; message: string; by: { name: string } | null } }
