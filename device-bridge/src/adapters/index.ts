import type { Adapter } from '../core/adapter';
import { PcscAdapter } from './pcsc';
import { SimulatorAdapter } from './simulators';

/** Every kind of hardware this bridge can talk to. Turned on by name in its settings. */
export const ADAPTERS: Record<string, () => Adapter> = {
  pcsc: () => new PcscAdapter(),
  simulators: () => new SimulatorAdapter(),
};
