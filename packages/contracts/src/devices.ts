import { z } from 'zod';
import { CARD_TECHNOLOGY_KEYS } from './cards';

/** What travels between the office server and the Device Bridge. */

export const DEVICE_KINDS = {
  READER: 'Card reader', PRINTER: 'Card printer', CONTROLLER: 'Door controller', TERMINAL: 'Attendance terminal',
} as const;
export type DeviceKind = keyof typeof DEVICE_KINDS;

export const DEVICE_STATES = { READY: 'Ready', BUSY: 'Working', OFFLINE: 'Not connected', ERROR: 'Needs attention' } as const;
export type DeviceState = keyof typeof DEVICE_STATES;

/** What a device can do. An adapter lists only what its device really supports. */
export const CAPABILITIES = {
  'card.detect': 'Notices cards', 'card.uid': 'Reads card numbers', 'card.read': 'Reads card contents', 'card.write': 'Writes card contents', 'card.secret': 'Checks secure cards',
  'print.color': 'Prints in colour', 'print.duplex': 'Prints both sides',
  'door.list': 'Keeps its own access list', 'door.release': 'Can release a door', 'door.mode': 'Can lock down or hold open',
  'attendance.collect': 'Collects attendance', 'status.report': 'Reports its state', simulate: 'Accepts pretend actions',
} as const;
export type Capability = keyof typeof CAPABILITIES;

const key = z.string().min(1).max(120);
const moment = z.iso.datetime();
const uid = z.string().regex(/^[0-9A-F]+$/);

export const deviceSchema = z.object({
  /** Stays the same across restarts, so settings follow the device. */
  key, name: z.string().max(200), kind: z.enum(Object.keys(DEVICE_KINDS) as [DeviceKind, ...DeviceKind[]]), adapter: z.string().max(60),
  simulated: z.boolean(), capabilities: z.array(z.enum(Object.keys(CAPABILITIES) as [Capability, ...Capability[]])),
  state: z.enum(Object.keys(DEVICE_STATES) as [DeviceState, ...DeviceState[]]), detail: z.string().max(300).nullable(),
});
export type DeviceInfo = z.infer<typeof deviceSchema>;

export const BRIDGE_EVENTS = {
  'card.presented': z.object({ uid, technology: z.enum(CARD_TECHNOLOGY_KEYS).nullable(), secretChecked: z.boolean(), detail: z.string().max(300).nullable() }),
  'card.unreadable': z.object({ detail: z.string().max(300) }),
  'door.decided': z.object({ doorId: z.uuid(), uid: uid.nullable(), granted: z.boolean(), reason: z.string().nullable() }),
  'door.changed': z.object({ doorId: z.uuid(), state: z.enum(['OPENED', 'CLOSED', 'FORCED', 'HELD_OPEN']) }),
} as const;
export type BridgeEventKind = keyof typeof BRIDGE_EVENTS;
export const bridgeEventSchema = z.object({ id: z.uuid(), at: moment, deviceKey: key, kind: z.enum(Object.keys(BRIDGE_EVENTS) as [BridgeEventKind, ...BridgeEventKind[]]), data: z.unknown() });
export type BridgeEvent = z.infer<typeof bridgeEventSchema>;

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const access = z.object({ uid, doorId: z.uuid(), windows: z.array(z.object({ days: z.array(z.number().int()), from: clock, to: clock })), validFrom: moment.nullable(), validUntil: moment.nullable() });

/** The only things a device can be asked to do. Each names the ability the device must have. */
export const BRIDGE_COMMANDS = {
  'device.test': { needs: 'status.report', args: z.object({}).strict() },
  'card.read': { needs: 'card.read', args: z.object({}).strict() },
  'card.write': { needs: 'card.write', args: z.object({ url: z.url().max(200) }).strict() },
  'printer.print': { needs: 'status.report', args: z.object({ jobId: z.uuid(), title: z.string().max(200), copies: z.number().int().min(1).max(5), sides: z.array(z.object({ side: z.enum(['FRONT', 'BACK']), png: z.string().max(8_000_000) })).min(1).max(2) }).strict() },
  'controller.load': { needs: 'door.list', args: z.object({ version: z.number().int(), timeZone: z.string(), doors: z.array(z.object({ id: z.uuid(), number: z.number().int(), needs: z.enum(['BASIC', 'STRONG']), mode: z.enum(['NORMAL', 'LOCKED', 'OPEN']) })), entries: z.array(access) }).strict() },
  'controller.release': { needs: 'door.release', args: z.object({ doorId: z.uuid(), seconds: z.number().int().min(1).max(30) }).strict() },
  'simulate.card': { needs: 'simulate', args: z.object({ uid, technology: z.enum(CARD_TECHNOLOGY_KEYS).nullable(), doorId: z.uuid().optional() }).strict() },
  'simulate.state': { needs: 'simulate', args: z.object({ state: z.enum(['READY', 'OFFLINE', 'ERROR']) }).strict() },
  'simulate.door': { needs: 'simulate', args: z.object({ doorId: z.uuid(), state: z.enum(['OPENED', 'CLOSED', 'FORCED', 'HELD_OPEN']) }).strict() },
} as const satisfies Record<string, { needs: Capability; args: z.ZodType }>;
export type BridgeCommandName = keyof typeof BRIDGE_COMMANDS;
export type BridgeCommandArgs<K extends BridgeCommandName> = z.infer<(typeof BRIDGE_COMMANDS)[K]['args']>;

export const bridgeCommandSchema = z.object({ id: z.uuid(), name: z.enum(Object.keys(BRIDGE_COMMANDS) as [BridgeCommandName, ...BridgeCommandName[]]), deviceKey: key, args: z.unknown(), expiresAt: moment });
export type BridgeCommand = z.infer<typeof bridgeCommandSchema>;
export const commandResultSchema = z.object({ ok: z.boolean(), detail: z.string().max(500).nullable(), data: z.unknown().optional() });
export type CommandResult = z.infer<typeof commandResultSchema>;
