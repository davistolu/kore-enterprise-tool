import type { BridgeCommandArgs, BridgeCommandName, BridgeEventKind, BRIDGE_EVENTS, CommandResult, DeviceInfo } from '@kore/contracts';
import type { z } from 'zod';

/** A command after its contents have been checked. */
export type Command = { [K in BridgeCommandName]: { name: K; args: BridgeCommandArgs<K> } }[BridgeCommandName];

export interface Device {
  /** Read again after every change, so return what is true now. */
  readonly info: DeviceInfo;
  run(command: Command): Promise<CommandResult>;
}

export interface AdapterHost {
  add(device: Device): void;
  /** Call after a device's `info` changes. */
  changed(): void;
  emit<K extends BridgeEventKind>(deviceKey: string, kind: K, data: z.infer<(typeof BRIDGE_EVENTS)[K]>): void;
  log(message: string): void;
  dataDir: string;
}

/**
 * One family of hardware. To support a new make, write one of these and add it to `adapters/index.ts`.
 * List only what the device can really do: nothing else in the system will assume it.
 */
export interface Adapter {
  readonly name: string;
  start(host: AdapterHost): Promise<void>;
  stop(): Promise<void>;
}

export const ok = (detail: string | null = null, data?: unknown): CommandResult => ({ ok: true, detail, data });
export const failed = (detail: string): CommandResult => ({ ok: false, detail });
