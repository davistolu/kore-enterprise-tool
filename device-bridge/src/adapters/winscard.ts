import { createRequire } from 'node:module';
import type koffiType from 'koffi';
import type { Transmit } from './ntag215';

/** The few things needed from Windows' own smart card service (winscard.dll). */
export interface CardService {
  readers(): string[];
  cardPresent(reader: string): boolean;
  connect(reader: string): Promise<{ transmit: Transmit; close: () => Promise<void> }>;
  close(): void;
}

const NO_READERS = [0x8010002e, 0x8010001e, 0x8010001d];
const TIMEOUT = 0x8010000a;
const PRESENT = 0x20;
const SHARED = 2;
const T0_OR_T1 = 3;
const LEAVE = 0;

let lib: ReturnType<typeof load> | undefined;

function load() {
  if (process.platform !== 'win32') throw new Error('USB card readers are supported on Windows only for now.');
  // Loaded on first use, so the bridge still runs without it on computers that have no readers.
  const koffi = createRequire(typeof __filename === 'string' ? __filename : import.meta.url)('koffi') as typeof koffiType;
  const dll = koffi.load('winscard.dll');
  koffi.struct('SCARD_READERSTATEW', { szReader: 'const char16_t *', pvUserData: 'void *', dwCurrentState: 'uint32_t', dwEventState: 'uint32_t', cbAtr: 'uint32_t', rgbAtr: koffi.array('uint8_t', 36) });
  koffi.struct('SCARD_IO_REQUEST', { dwProtocol: 'uint32_t', cbPciLength: 'uint32_t' });
  return {
    establish: dll.func('uint32_t __stdcall SCardEstablishContext(uint32_t scope, void *a, void *b, _Out_ uintptr_t *context)'),
    release: dll.func('uint32_t __stdcall SCardReleaseContext(uintptr_t context)'),
    list: dll.func('uint32_t __stdcall SCardListReadersW(uintptr_t context, void *groups, _Out_ uint8_t *readers, _Inout_ uint32_t *length)'),
    status: dll.func('uint32_t __stdcall SCardGetStatusChangeW(uintptr_t context, uint32_t timeout, _Inout_ SCARD_READERSTATEW *states, uint32_t count)'),
    connect: dll.func('uint32_t __stdcall SCardConnectW(uintptr_t context, const char16_t *reader, uint32_t share, uint32_t protocols, _Out_ uintptr_t *card, _Out_ uint32_t *protocol)'),
    disconnect: dll.func('uint32_t __stdcall SCardDisconnect(uintptr_t card, uint32_t disposition)'),
    transmit: dll.func('uint32_t __stdcall SCardTransmit(uintptr_t card, SCARD_IO_REQUEST *send, const uint8_t *data, uint32_t length, void *recv, _Out_ uint8_t *reply, _Inout_ uint32_t *replyLength)'),
  };
}

const hex = (code: number) => `0x${code.toString(16).toUpperCase()}`;

export function openCardService(): CardService {
  const api = (lib ??= load());
  const out = [0];
  const opened = api.establish(2, null, null, out) as number;
  if (opened !== 0) throw new Error(`The card service in Windows isn’t available (${hex(opened)}).`);
  const context = out[0];
  /** Runs off the main thread, so a slow card can't hold everything else up. */
  const later = (fn: { async: (...a: unknown[]) => void }, ...args: unknown[]) => new Promise<number>((res, rej) => fn.async(...args, (e: Error | null, r: number) => (e ? rej(e) : res(r))));

  return {
    readers() {
      const length = [16_384];
      const buffer = Buffer.alloc(length[0] * 2);
      const r = api.list(context, null, buffer, length) as number;
      if (NO_READERS.slice(0, 1).includes(r)) return [];
      if (r !== 0) throw new Error(NO_READERS.includes(r) ? 'The card service in Windows has stopped. It starts again when a reader is plugged in.' : `Readers couldn’t be listed (${hex(r)}).`);
      return buffer.toString('utf16le', 0, length[0] * 2).split('\0').filter(Boolean);
    },
    cardPresent(reader) {
      const states = [{ szReader: reader, pvUserData: null, dwCurrentState: 0, dwEventState: 0, cbAtr: 0, rgbAtr: new Array(36).fill(0) }];
      const r = api.status(context, 0, states, 1) as number;
      if (r !== 0 && r !== TIMEOUT) throw new Error(`A reader stopped answering (${hex(r)}).`);
      return (states[0].dwEventState & PRESENT) !== 0;
    },
    async connect(reader) {
      const card = [0];
      const protocol = [0];
      const r = await later(api.connect as never, context, reader, SHARED, T0_OR_T1, card, protocol);
      if (r !== 0) throw new Error(`The card couldn’t be reached (${hex(r)}).`);
      return {
        transmit: async (apdu) => {
          const reply = Buffer.alloc(300);
          const length = [reply.length];
          const s = await later(api.transmit as never, card[0], { dwProtocol: protocol[0], cbPciLength: 8 }, apdu, apdu.length, null, reply, length);
          if (s !== 0) throw new Error(`The card stopped answering (${hex(s)}).`);
          return reply.subarray(0, length[0]);
        },
        close: async () => void (await later(api.disconnect as never, card[0], LEAVE)),
      };
    },
    close: () => void api.release(context),
  };
}
