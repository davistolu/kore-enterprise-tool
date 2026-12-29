import { WebSocket } from 'ws';
import { LinkDenied, proveLink, type ProveOptions } from './handshake';
import type { LinkSession } from './session';

export type LinkStatus = 'CONNECTED' | 'CONNECTING' | 'WAITING' | 'REFUSED' | 'STOPPED';

export interface LinkClientOptions {
  url: string;
  /** Read again for each attempt, so a changed key is picked up. */
  identity: () => ProveOptions;
  /** Call `session.listen` here. Messages that arrive first are kept until then. */
  onOpen: (session: LinkSession) => void | Promise<void>;
  onStatus?: (status: LinkStatus, detail: string | null) => void;
  minWaitMs?: number;
  maxWaitMs?: number;
}

/** Keeps one outbound connection alive. After a drop it waits a little longer each time, with some randomness. */
export class LinkClient {
  session: LinkSession | null = null;
  status: LinkStatus = 'STOPPED';
  detail: string | null = null;
  private stopped = true;
  private attempt = 0;
  private timer?: NodeJS.Timeout;
  private ws?: WebSocket;

  constructor(private readonly o: LinkClientOptions) {}

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.ws?.terminate();
    this.session = null;
    this.set('STOPPED', null);
  }

  /** Drops the current connection and tries again now. */
  reconnect() {
    if (this.stopped) return;
    this.attempt = 0;
    if (this.session) this.session.close(1000, 'reconnecting');
    else {
      clearTimeout(this.timer);
      this.ws?.terminate();
      void this.connect();
    }
  }

  private async connect() {
    if (this.stopped) return;
    this.set('CONNECTING', null);
    const ws = new WebSocket(this.o.url, { handshakeTimeout: 10_000, maxPayload: 32 * 1024 * 1024 });
    this.ws = ws;
    try {
      const session = await proveLink(ws, this.o.identity());
      if (this.stopped) return ws.terminate();
      this.session = session;
      this.attempt = 0;
      this.keepAlive(ws);
      session.onClose(() => {
        if (this.ws !== ws) return;
        this.session = null;
        this.retry('WAITING', 'The connection dropped.');
      });
      this.set('CONNECTED', null);
      await this.o.onOpen(session);
    } catch (e) {
      if (this.ws !== ws || this.stopped) return;
      if (this.session) return this.session.close(1011, 'setup failed');
      const refused = e instanceof LinkDenied && (e.code === 4401 || e.code === 4403);
      this.retry(refused ? 'REFUSED' : 'WAITING', e instanceof Error ? e.message : String(e));
    }
  }

  private retry(status: LinkStatus, detail: string) {
    if (this.stopped) return;
    this.set(status, detail);
    const { minWaitMs = 1_000, maxWaitMs = 60_000 } = this.o;
    const wait = Math.min(maxWaitMs, minWaitMs * 2 ** this.attempt++);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.connect(), wait * (0.7 + Math.random() * 0.6));
  }

  /** A cable pulled out sends no goodbye, so silence is checked for. */
  private keepAlive(ws: WebSocket) {
    let alive = true;
    ws.on('pong', () => (alive = true));
    const t = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 20_000);
    t.unref();
    ws.on('close', () => clearInterval(t));
  }

  private set(status: LinkStatus, detail: string | null) {
    this.status = status;
    this.detail = detail;
    this.o.onStatus?.(status, detail);
  }
}
