import { z } from 'zod';
import { PUNCHES } from './attendance';
import { REFUSALS } from './access';
import { CARD_TECHNOLOGY_KEYS } from './cards';

/** What travels between the cloud and an office server. Both ends check every message against these. */

/** Largest picture of one side of a card. */
export const MAX_PRINT_BYTES = 5_000_000;
/** Pictures travel in pieces, so a slow line never holds up attendance or door events for long. */
export const PRINT_PIECE_BYTES = 256 * 1024;

const id = z.uuid();
const moment = z.iso.datetime();
const name = z.string().min(1).max(200);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const days = z.array(z.number().int().min(1).max(7));

/** What a person may do on the office screens. Set in the cloud and copied down. */
export const LOCAL_PERMISSIONS = {
  'local.view': 'See the office screens',
  'local.cards': 'Register and block cards at an office',
  'local.attendance': 'Record attendance for someone at an office',
  'local.access': 'Control doors at an office',
  'local.devices': 'Manage devices at an office',
} as const;
export type LocalPermission = keyof typeof LOCAL_PERMISSIONS;
const localPermission = z.enum(Object.keys(LOCAL_PERMISSIONS) as [LocalPermission, ...LocalPermission[]]);

/**
 * Records the cloud owns and an office keeps a copy of. Only what the office needs to work: no pay, bank,
 * medical or contact details ever appear here.
 */
export const RECORDS = {
  office: z.object({ name, code: z.string(), organisation: name, timeZone: z.string(), repeatTapSeconds: z.number().int(), forgottenAfterHours: z.number().int(), holidays: z.array(z.iso.date()).default([]) }),
  /** `signInStamp` changes with the password, so an office drops its offline copy of the old one. */
  operator: z.object({ name, email: z.string(), permissions: z.array(localPermission), signInStamp: z.string().max(40) }),
  shift: z.object({ name, start: clock, end: clock, breakMinutes: z.number().int(), days, lateAfterMinutes: z.number().int(), earlyBeforeMinutes: z.number().int(), overtimeAfterMinutes: z.number().int() }),
  employee: z.object({ staffNumber: z.string(), name, department: z.string().nullable(), position: z.string().nullable(), status: z.enum(['ACTIVE', 'SUSPENDED', 'LEFT']), shiftId: id.nullable(), startsOn: z.iso.date().default('1970-01-01'),
    /** Whole days of approved leave. The kind of leave is private and stays in the cloud. */
    away: z.array(z.object({ from: z.iso.date(), to: z.iso.date() })).default([]) }),
  card: z.object({ uid: z.string(), technology: z.enum(CARD_TECHNOLOGY_KEYS), status: z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']), employeeId: id.nullable(), validUntil: moment.nullable() }),
  device: z.object({ name, purpose: z.enum(['ATTENDANCE', 'BREAK', 'REGISTRATION', 'DOOR', 'PRINTING', 'NONE']), location: z.string().nullable(), doorId: id.nullable(), key: z.string(), enabled: z.boolean() }),
  door: z.object({ name, location: z.string().nullable(), needs: z.enum(['BASIC', 'STRONG']), mode: z.enum(['NORMAL', 'LOCKED', 'OPEN']), modeReason: z.string().nullable().default(null), controllerKey: z.string().nullable(), controllerDoor: z.number().int().default(1) }),
  /** One person's permission for one door, already worked out from groups and schedules. */
  grant: z.object({ employeeId: id, doorId: id, windows: z.array(z.object({ days, from: clock, to: clock })), validFrom: moment.nullable(), validUntil: moment.nullable() }),
  /** The pictures themselves are fetched separately with `print.file`, and checked against `sha256`. */
  printJob: z.object({ deviceKey: z.string(), title: z.string(), copies: z.number().int().min(1).max(5), sides: z.array(z.object({ side: z.enum(['FRONT', 'BACK']), sha256: z.string().length(64), size: z.number().int().positive().max(MAX_PRINT_BYTES) })).min(1).max(2) }),
} as const;
export type RecordKind = keyof typeof RECORDS;
export type RecordData<K extends RecordKind = RecordKind> = z.infer<(typeof RECORDS)[K]>;
export const RECORD_KINDS = Object.keys(RECORDS) as [RecordKind, ...RecordKind[]];

/** One numbered change. `data` is null when the office should forget the record. */
export const changeSchema = z.object({ seq: z.number().int().positive(), kind: z.string(), id, data: z.unknown().nullable() });
export type Change = z.infer<typeof changeSchema>;

const by = z.object({ id, name }).nullable();

/** Things that happened at an office. The office writes them once and never edits them. */
export const EVENTS = {
  'attendance.recorded': z.object({ employeeId: id, cardId: id.nullable(), punch: z.enum(PUNCHES), workDay: z.iso.date(), method: z.enum(['CARD', 'OPERATOR']), device: z.string().nullable(), by, note: z.string().max(300).nullable(), simulated: z.boolean() }),
  'access.decided': z.object({ doorId: id, uid: z.string().nullable(), cardId: id.nullable(), employeeId: id.nullable(), granted: z.boolean(), reason: z.enum(Object.keys(REFUSALS) as [keyof typeof REFUSALS]).nullable(), decidedBy: z.enum(['CONTROLLER', 'OPERATOR']), by, simulated: z.boolean() }),
  'door.changed': z.object({ doorId: id, state: z.enum(['OPENED', 'CLOSED', 'FORCED', 'HELD_OPEN', 'UNLOCKED', 'LOCKED_DOWN', 'EMERGENCY_OPEN', 'NORMAL']), by, reason: z.string().max(300).nullable(), simulated: z.boolean() }),
  /** `replaces` is the person's earlier card, when this one takes its place on purpose. */
  'card.registered': z.object({ cardId: id, uid: z.string(), technology: z.enum(CARD_TECHNOLOGY_KEYS), employeeId: id, replaces: id.nullable(), by, simulated: z.boolean() }),
  'card.blocked': z.object({ cardId: id, reason: z.string().min(1).max(300), by }),
  /** `upTo` is the newest cloud change the controller's list includes, so the cloud knows a removal reached the door. */
  'controller.updated': z.object({ deviceKey: z.string(), entries: z.number().int(), upTo: z.number().int(), ok: z.boolean(), detail: z.string().nullable() }),
  'device.changed': z.object({ deviceKey: z.string(), name, kind: z.string(), adapter: z.string(), capabilities: z.array(z.string()), state: z.string(), detail: z.string().nullable(), simulated: z.boolean() }),
  'print.changed': z.object({ jobId: id, status: z.enum(['PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED']), detail: z.string().nullable(), simulated: z.boolean() }),
  'log.written': z.object({ level: z.enum(['INFO', 'WARNING', 'ERROR']), area: z.string().max(40), message: z.string().max(500), by }),
} as const;
export type EventKind = keyof typeof EVENTS;
export type EventData<K extends EventKind = EventKind> = z.infer<(typeof EVENTS)[K]>;

export const officeEventSchema = z.object({ id, kind: z.string().max(60), at: moment, data: z.unknown() });
export type OfficeEvent = z.infer<typeof officeEventSchema>;

/** Checks an event's contents. Returns a plain reason when they are wrong. */
export function checkEvent(e: OfficeEvent): { ok: true; kind: EventKind } | { ok: false; reason: string } {
  if (!Object.hasOwn(EVENTS, e.kind)) return { ok: false, reason: `Unknown kind of event: ${e.kind}` };
  const parsed = EVENTS[e.kind as EventKind].safeParse(e.data);
  return parsed.success ? { ok: true, kind: e.kind as EventKind } : { ok: false, reason: `Wrong contents: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}` };
}

export const healthSchema = z.object({
  version: z.string().max(40),
  bridgeVersion: z.string().max(40).nullable(),
  bridgeOnline: z.boolean(),
  startedAt: moment,
  cpuPercent: z.number().min(0).max(100),
  memoryPercent: z.number().min(0).max(100),
  diskPercent: z.number().min(0).max(100).nullable(),
  /** Events saved at the office that the cloud has not confirmed yet. */
  waiting: z.number().int().min(0),
  oldestWaitingAt: moment.nullable(),
  problems: z.number().int().min(0),
  appliedSeq: z.number().int().min(0),
  devices: z.array(z.object({ key: z.string(), name, kind: z.string(), state: z.string(), simulated: z.boolean() })).max(200),
});
export type OfficeHealth = z.infer<typeof healthSchema>;

/** The only things the cloud can ask an office server to do. Nothing here runs a program or reads a file. */
export const OFFICE_COMMANDS = {
  'sync.restart': { label: 'Send everything again', args: z.object({}).strict() },
  'devices.refresh': { label: 'Look for devices again', args: z.object({}).strict() },
  'bridge.reconnect': { label: 'Reconnect the Device Bridge', args: z.object({}).strict() },
  'controllers.update': { label: 'Send access lists to door controllers', args: z.object({}).strict() },
  'keys.rotate': { label: 'Change this server’s security key', args: z.object({}).strict() },
} as const;
export type OfficeCommandName = keyof typeof OFFICE_COMMANDS;
export const officeCommandSchema = z.object({ id, name: z.enum(Object.keys(OFFICE_COMMANDS) as [OfficeCommandName, ...OfficeCommandName[]]), args: z.unknown(), expiresAt: moment });
export type OfficeCommand = z.infer<typeof officeCommandSchema>;

/** Longest a scan waits for someone to hold a card to the reader. */
export const CARD_SCAN_MS = 45_000;
const scannedCard = z.object({ readId: id, uid: z.string(), technology: z.enum(CARD_TECHNOLOGY_KEYS).nullable(), simulated: z.boolean(), device: name, holder: z.string().nullable() });
export type ScannedCard = z.infer<typeof scannedCard>;

/** What someone at the cloud's screens can do with a reader at the office, while they wait. */
export const OFFICE_ASKS = {
  'card.scan': z.object({ deviceKey: z.string().max(200) }),
  'card.scan-stop': z.object({ deviceKey: z.string().max(200) }),
  'card.give': z.object({ employeeId: id, readId: id, replace: z.boolean(), by: z.object({ id, name }) }),
} as const;
export type OfficeAsk = keyof typeof OFFICE_ASKS;
export const officeAnswerSchema = z.discriminatedUnion('ok', [z.object({ ok: z.literal(true), read: scannedCard.optional(), cardId: id.optional() }), z.object({ ok: z.literal(false), code: z.string(), detail: z.string() })]);
export type OfficeAnswer = z.infer<typeof officeAnswerSchema>;

/** Requests over the cloud link, with their answers. */
export const CLOUD_ASKS = {
  /** Office asks for everything after the last change it saved. */
  'changes.pull': { body: z.object({ after: z.number().int().min(0), limit: z.number().int().min(1).max(500) }), answer: z.object({ changes: z.array(changeSchema), latest: z.number().int().min(0) }) },
  'changes.applied': { body: z.object({ seq: z.number().int().min(0) }), answer: z.object({}) },
  'events.push': { body: z.object({ events: z.array(officeEventSchema).min(1).max(200) }), answer: z.object({ saved: z.array(id), refused: z.array(z.object({ id, reason: z.string() })), /** Highest change number once these were saved. Changes above it already take them into account. */ latest: z.number().int().min(0) }) },
  'health.report': { body: healthSchema, answer: z.object({}) },
  /** Checks a password for someone signing in at the office. The office then keeps its own scrambled copy for working offline. */
  'operator.verify': { body: z.object({ email: z.string().max(254), password: z.string().max(200), code: z.string().max(10).nullable() }), answer: z.object({ result: z.enum(['OK', 'WRONG', 'CODE_NEEDED']), operatorId: id.nullable() }) },
  /** One piece of a picture waiting to be printed at this office. Null when the job is no longer waiting. */
  'print.file': { body: z.object({ jobId: id, side: z.enum(['FRONT', 'BACK']), offset: z.number().int().min(0) }), answer: z.object({ data: z.string().max(400_000).nullable() }) },
  'keys.replace': { body: z.object({ publicKey: z.string() }), answer: z.object({}) },
} as const;
export type CloudAsk = keyof typeof CLOUD_ASKS;

export const pairRequestSchema = z.object({ code: z.string().trim().min(8).max(20), publicKey: z.string().max(400), hostName: z.string().max(100), version: z.string().max(40) });
export const pairAnswerSchema = z.object({ serverId: id, name, office: name });
export type PairAnswer = z.infer<typeof pairAnswerSchema>;

/** How the office server's connection to the cloud stands. WAITING means it dropped and will be tried again. */
export type CloudState = 'CONNECTED' | 'CONNECTING' | 'WAITING' | 'REFUSED' | 'STOPPED';
