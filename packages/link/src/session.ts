import { randomUUID } from 'node:crypto';
import type { RawData, WebSocket } from 'ws';
import { z } from 'zod';

const frameSchema = z.object({ n: z.number().int().positive(), t: z.string().max(60), id: z.uuid().optional(), re: z.uuid().optional(), error: z.string().max(500).optional(), b: z.unknown().optional() });
type Frame = z.infer<typeof frameSchema>;

export class LinkClosed extends Error {
  constructor(message = 'The connection closed.') {
    super(message);
  }
}
/** The other side received the request and refused it. */
export class LinkRefused extends Error {}

export type AskHandler = (type: string, body: unknown) => Promise<unknown>;

export interface LinkHandlers {
  ask?: AskHandler;
  tell?: (type: string, body: unknown) => void;
}

/**
 * One proven connection. Every message carries a number that must rise by exactly one, so a message can't
 * be repeated, dropped or put in a different order without the link closing.
 */
export class LinkSession {
  private sent = 0;
  private received = 0;
  private closed = false;
  private readonly waiting = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private readonly closers: (() => void)[] = [];
  private handlers: LinkHandlers | null = null;
  /** Messages that arrived before anyone was listening. */
  private early: Frame[] = [];

  constructor(
    readonly peerId: string,
    private readonly ws: WebSocket,
  ) {
    ws.on('message', (raw) => this.receive(raw));
    ws.on('close', () => this.finish());
    ws.on('error', () => ws.terminate());
  }

  get open() {
    return !this.closed && this.ws.readyState === this.ws.OPEN;
  }

  /** Starts handling messages. Anything that arrived earlier is handled now, in order. */
  listen(handlers: LinkHandlers) {
    this.handlers = handlers;
    for (const f of this.early.splice(0)) this.handle(f);
  }

  onClose(fn: () => void) {
    if (this.closed) fn();
    else this.closers.push(fn);
  }

  /** Sends without expecting an answer. Returns false when the link is down. */
  tell(type: string, body?: unknown): boolean {
    if (!this.open) return false;
    this.send({ t: type, b: body });
    return true;
  }

  ask<T = unknown>(type: string, body?: unknown, timeoutMs = 20_000): Promise<T> {
    if (!this.open) return Promise.reject(new LinkClosed('Not connected.'));
    const id = randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new LinkClosed(`No answer to ${type}.`));
      }, timeoutMs);
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.send({ t: type, id, b: body });
    });
  }

  close(code = 1000, reason = '') {
    this.ws.close(code, reason);
    setTimeout(() => this.ws.terminate(), 1_000).unref();
  }

  private send(f: Omit<Frame, 'n'>) {
    this.ws.send(JSON.stringify({ n: ++this.sent, ...f }));
  }

  private receive(raw: RawData) {
    let frame: Frame;
    try {
      frame = frameSchema.parse(JSON.parse((raw as Buffer).toString('utf8')));
    } catch {
      return this.close(4400, 'bad message');
    }
    if (frame.n !== this.received + 1) return this.close(4409, 'out of order');
    this.received = frame.n;
    if (frame.re) {
      const w = this.waiting.get(frame.re);
      if (!w) return;
      this.waiting.delete(frame.re);
      clearTimeout(w.timer);
      if (frame.error !== undefined) w.reject(new LinkRefused(frame.error));
      else w.resolve(frame.b);
      return;
    }
    if (this.handlers) this.handle(frame);
    else if (this.early.push(frame) > 100) this.close(4429, 'too much too soon');
  }

  private handle({ id, t, b }: Frame) {
    if (!id) return this.handlers?.tell?.(t, b);
    const work = this.handlers?.ask?.(t, b) ?? Promise.reject(new Error(`Nothing handles ${t}.`));
    void work.then(
      (answer) => this.open && this.send({ t, re: id, b: answer ?? {} }),
      (e: unknown) => this.open && this.send({ t, re: id, error: (e instanceof Error ? e.message : 'Failed.').slice(0, 500) }),
    );
  }

  private finish() {
    if (this.closed) return;
    this.closed = true;
    for (const w of this.waiting.values()) {
      clearTimeout(w.timer);
      w.reject(new LinkClosed());
    }
    this.waiting.clear();
    for (const fn of this.closers) fn();
  }
}
