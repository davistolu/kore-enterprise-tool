import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { randomUUID } from 'node:crypto';
import { type Change, CLOUD_ASKS, type CloudAsk, type OfficeEvent, PRINT_PIECE_BYTES, type RecordData, type RecordKind } from '@kore/contracts';
import { acceptLink, type LinkSession } from '@kore/link';
import { WebSocketServer } from 'ws';

export const ids = { server: randomUUID(), branch: randomUUID(), hr: randomUUID(), shift: randomUUID() };
export const CODE = 'ABCD-EFGH-JKMN';

/** Keeps the same promises as the real cloud, from memory. The real one is tested in backend/test/api/offices.test.ts. */
export class FakeCloud {
  readonly events: OfficeEvent[] = [];
  readonly passwords = new Map<string, { id: string; password: string }>();
  private readonly feed = new Map<string, Change>();
  seq = 0;
  applied = 0;
  health: unknown = null;
  /** Saves the events, then drops the line before answering. The worst moment for it to happen. */
  dropAfterSaving = 0;
  key: string | null = null;
  nextKey: string | null = null;
  session: LinkSession | null = null;
  /** Pictures waiting to be printed, by job and side. */
  readonly pictures = new Map<string, Buffer>();
  private server?: Server;
  private readonly sockets = new Set<Socket>();
  port = 0;

  put<K extends RecordKind>(kind: K, id: string, data: RecordData<K> | null) {
    this.feed.set(`${kind}:${id}`, { seq: ++this.seq, kind, id, data });
    this.session?.tell('changes.ready');
  }

  /** What a restore from a backup leaves behind: an older feed, and none of the events that came after it. */
  goBack(seq: number) {
    for (const [k, c] of this.feed) if (c.seq > seq) this.feed.delete(k);
    this.seq = seq;
    this.events.length = 0;
  }

  async start() {
    const wss = new WebSocketServer({ noServer: true });
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        const b = JSON.parse(body) as { code: string; publicKey: string };
        res.setHeader('Content-Type', 'application/json');
        if (b.code !== CODE) return void res.writeHead(410).end(JSON.stringify({ error: { code: 'code_expired', message: 'That code isn’t right.' } }));
        this.key = b.publicKey;
        res.end(JSON.stringify({ serverId: ids.server, name: 'Lagos server', office: 'Lagos' }));
      });
    });
    this.server.on('connection', (s) => {
      this.sockets.add(s);
      s.on('close', () => this.sockets.delete(s));
    });
    this.server.on('upgrade', (req, socket, head) =>
      wss.handleUpgrade(req, socket, head, (ws) => {
        acceptLink(ws, { service: 'kore-cloud', keysOf: async (id) => (id === ids.server ? [this.key, this.nextKey].filter((k): k is string => !!k) : null) })
          .then(({ session, publicKey }) => {
            if (publicKey === this.nextKey) [this.key, this.nextKey] = [publicKey, null];
            this.session = session;
            session.listen({ ask: async (type, body) => this.answer(type as CloudAsk, CLOUD_ASKS[type as CloudAsk].body.parse(body) as never) });
          })
          .catch(() => undefined);
      }),
    );
    await new Promise<void>((ok) => this.server!.listen(this.port, '127.0.0.1', ok));
    this.port = (this.server.address() as AddressInfo).port;
  }

  /** The internet going down: every connection ends without a goodbye. */
  async stop() {
    this.session = null;
    for (const s of this.sockets) s.destroy();
    await new Promise((ok) => this.server!.close(ok));
  }

  private answer(type: CloudAsk, b: never): unknown {
    const body = b as { after: number; limit: number; seq: number; events: OfficeEvent[]; email: string; password: string; publicKey: string; jobId: string; side: string; offset: number };
    switch (type) {
      case 'changes.pull':
        return { changes: [...this.feed.values()].filter((c) => c.seq > body.after).sort((x, y) => x.seq - y.seq).slice(0, body.limit), latest: this.seq };
      case 'changes.applied':
        this.applied = body.seq;
        return {};
      case 'events.push': {
        for (const e of body.events) if (!this.events.some((x) => x.id === e.id)) this.events.push(e);
        if (this.dropAfterSaving-- > 0) {
          for (const s of this.sockets) s.destroy();
          return {};
        }
        return { saved: body.events.map((e) => e.id), refused: [], latest: this.seq };
      }
      case 'health.report':
        this.health = b;
        return {};
      case 'operator.verify': {
        const u = this.passwords.get(body.email);
        return u?.password === body.password ? { result: 'OK', operatorId: u.id } : { result: 'WRONG', operatorId: null };
      }
      case 'print.file':
        return { data: this.pictures.get(`${body.jobId}-${body.side}`)?.subarray(body.offset, body.offset + PRINT_PIECE_BYTES).toString('base64') ?? null };
      case 'keys.replace':
        this.nextKey = body.publicKey;
        return {};
    }
  }

  of = (kind: string) => this.events.filter((e) => e.kind === kind);
}
