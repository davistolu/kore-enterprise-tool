import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { Injectable, Logger, type BeforeApplicationShutdown } from '@nestjs/common';
import { WebSocket, WebSocketServer } from 'ws';

type Upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => Promise<void>;

/** Owns WebSocket upgrades. Each path decides for itself who may connect; unknown paths are refused. */
@Injectable()
export class RealtimeService implements BeforeApplicationShutdown {
  private readonly log = new Logger('Realtime');
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  private readonly routes = new Map<string, Upgrade>();
  private readonly byUser = new Map<string, Set<WebSocket>>();
  private readonly alive = new WeakSet<WebSocket>();
  private pinger?: NodeJS.Timeout;

  attach(http: Server) {
    http.on('upgrade', (req, socket, head) => {
      socket.on('error', () => socket.destroy());
      const route = this.routes.get(new URL(req.url ?? '/', 'http://local').pathname);
      if (!route) return this.refuse(socket, 404);
      route(req, socket, head).catch((e: Error) => {
        this.log.warn(`Connection refused: ${e.message}`);
        this.refuse(socket, 500);
      });
    });
    this.pinger = setInterval(() => {
      for (const ws of this.server.clients) {
        if (!this.alive.has(ws)) ws.terminate();
        else {
          this.alive.delete(ws);
          ws.ping();
        }
      }
    }, 30_000);
    this.pinger.unref();
  }

  route(path: string, handler: Upgrade) {
    this.routes.set(path, handler);
  }

  accept(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<WebSocket> {
    return new Promise((resolve) =>
      this.server.handleUpgrade(req, socket, head, (ws) => {
        this.alive.add(ws);
        ws.on('pong', () => this.alive.add(ws));
        ws.on('error', () => ws.terminate());
        resolve(ws);
      }),
    );
  }

  refuse(socket: Duplex, status: 401 | 403 | 404 | 500) {
    if (!socket.destroyed) socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\n\r\n`);
  }

  join(userId: string, ws: WebSocket) {
    const set = this.byUser.get(userId) ?? new Set();
    set.add(ws);
    this.byUser.set(userId, set);
    ws.on('close', () => {
      set.delete(ws);
      if (!set.size) this.byUser.delete(userId);
    });
  }

  /** Tells a person's open windows that something changed. They then fetch it, so no private data travels here. */
  notifyUser(userId: string, topic: string) {
    for (const ws of this.byUser.get(userId) ?? []) if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ topic }));
  }

  /** Used when a session ends or an account is suspended. */
  disconnectUser(userId: string) {
    for (const ws of this.byUser.get(userId) ?? []) ws.close(4001, 'signed out');
  }

  /** Before the server closes, because closing waits for every open connection to end. */
  beforeApplicationShutdown() {
    clearInterval(this.pinger);
    for (const ws of this.server.clients) ws.terminate();
    this.server.close();
  }
}
