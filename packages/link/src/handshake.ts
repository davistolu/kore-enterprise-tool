import type { WebSocket } from 'ws';
import { z } from 'zod';
import { newNonce, signText, verifyText } from './keys';
import { LinkSession } from './session';

/**
 * How two sides prove who they are, before anything else is said:
 *   1. The accepting side sends a random challenge.
 *   2. The connecting side signs it, with its own ID, the service name and a challenge of its own.
 *   3. The accepting side checks the signature against the key it was given at pairing, then signs back.
 * A recorded answer is useless later, because the challenge is new each time.
 */
export const VERSION = 1;
const TIMEOUT = 10_000;
const challenge = z.object({ v: z.literal(VERSION), nonce: z.string().min(20).max(100) });
const proof = z.object({ id: z.uuid(), nonce: z.string().min(20).max(100), signature: z.string().max(200) });
const welcome = z.object({ ok: z.literal(true), signature: z.string().max(200).nullable() });

const clientText = (service: string, id: string, theirs: string, ours: string) => `kore-link/${VERSION}|connect|${service}|${id}|${theirs}|${ours}`;
const serverText = (service: string, id: string, nonce: string) => `kore-link/${VERSION}|accept|${service}|${id}|${nonce}`;

export class LinkDenied extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}

/** Waits for one message. `use` runs inside the message event itself, so nothing that follows it can slip past. */
function next<T, R = T>(ws: WebSocket, schema: z.ZodType<T>, use: (v: T) => R = (v) => v as unknown as R): Promise<R> {
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => {
      clearTimeout(timer);
      ws.off('message', onMessage);
      ws.off('close', onClose);
      ws.off('error', onError);
      fn();
    };
    const onMessage = (raw: unknown) =>
      done(() => {
        try {
          resolve(use(schema.parse(JSON.parse(String(raw)))));
        } catch (e) {
          reject(e instanceof LinkDenied ? e : new LinkDenied('Unexpected message.', 4400));
        }
      });
    const onClose = (code: number, reason: Buffer) => done(() => reject(new LinkDenied(reason.toString() || 'The connection closed.', code)));
    const onError = (e: Error) => done(() => reject(e));
    const timer = setTimeout(() => done(() => reject(new LinkDenied('Took too long.', 4408))), TIMEOUT);
    ws.on('message', onMessage);
    ws.on('close', onClose);
    ws.on('error', onError);
  });
}

export interface AcceptOptions {
  service: string;
  /** Public keys this peer may use, or null when it is unknown or revoked. */
  keysOf: (id: string) => Promise<string[] | null>;
  /** Signs back, so the other side knows who answered. Not needed when TLS already proves it. */
  privateKey?: string;
}

/** Accepting side. Closes the socket and throws when the other side can't prove itself. */
export async function acceptLink(ws: WebSocket, o: AcceptOptions): Promise<{ session: LinkSession; publicKey: string }> {
  try {
    const nonce = newNonce();
    const answer = next(ws, proof);
    ws.send(JSON.stringify({ v: VERSION, nonce }));
    const p = await answer;
    const keys = (await o.keysOf(p.id)) ?? [];
    const publicKey = keys.find((k) => verifyText(clientText(o.service, p.id, nonce, p.nonce), p.signature, k));
    if (!publicKey) throw new LinkDenied('Not recognised.', 4401);
    if (ws.readyState !== ws.OPEN) throw new LinkDenied('The connection closed.', 1006);
    const session = new LinkSession(p.id, ws);
    ws.send(JSON.stringify({ ok: true, signature: o.privateKey ? signText(serverText(o.service, p.id, p.nonce), o.privateKey) : null }));
    return { session, publicKey };
  } catch (e) {
    ws.close(e instanceof LinkDenied && e.code >= 4000 ? e.code : 4400, 'refused');
    setTimeout(() => ws.terminate(), 1_000).unref();
    throw e;
  }
}

export interface ProveOptions {
  service: string;
  id: string;
  privateKey: string;
  /** When given, the other side must prove it holds this key. */
  serverPublicKey?: string;
}

/** Connecting side. Call straight after creating the socket, so the first message isn't missed. */
export async function proveLink(ws: WebSocket, o: ProveOptions): Promise<LinkSession> {
  try {
    const c = await next(ws, challenge);
    const nonce = newNonce();
    // The session starts listening the moment the welcome arrives, so a message sent right after it is kept.
    const answer = next(ws, welcome, (w) => {
      if (o.serverPublicKey && !verifyText(serverText(o.service, o.id, nonce), w.signature ?? '', o.serverPublicKey)) throw new LinkDenied('The other side could not prove who it is.', 4403);
      return new LinkSession(o.id, ws);
    });
    ws.send(JSON.stringify({ id: o.id, nonce, signature: signText(clientText(o.service, o.id, c.nonce, nonce), o.privateKey) }));
    return await answer;
  } catch (e) {
    ws.terminate();
    throw e;
  }
}
