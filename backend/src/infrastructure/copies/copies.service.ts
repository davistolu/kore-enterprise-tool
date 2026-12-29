import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Client } from 'pg';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { CONNECT_MS } from '../../database/adapter';
import { PrismaService } from '../../database/prisma.service';

const CHANNEL = 'kore_copies';
/** PostgreSQL refuses a message of 8000 bytes or more. */
const LARGEST = 7_900;
/** How long another copy gets to say that a question is for it. */
const TAKE_MS = 1_500;
const CHECK_MS = 10_000;

interface Message { from: string; to?: string; kind: 'tell' | 'ask' | 'taken' | 'answer' | 'failed' | 'check'; topic?: string; id?: string; body?: unknown }
interface Waiting { taken: () => void; resolve: (v: unknown) => void; reject: (e: Error) => void }
/** Null when the question is for another copy. */
type Answerer = (body: never) => Promise<unknown> | null;

/** No copy of the API could deal with the question. */
export class NobodyAnswered extends Error {}

/**
 * Lets several copies of the API work as one. A live connection exists in only one of them, so the others
 * pass messages to it here. PostgreSQL carries them, on a connection of its own.
 *
 * A message can be lost while that connection is being restored, so nothing may depend on one arriving.
 */
@Injectable()
export class Copies implements OnModuleInit, OnApplicationShutdown {
  private readonly id = randomUUID();
  private readonly log = new Logger('Copies');
  private readonly listeners = new Map<string, (body: never) => void>();
  private readonly answerers = new Map<string, Answerer>();
  private readonly waiting = new Map<string, Waiting>();
  private client?: Client;
  private retry?: NodeJS.Timeout;
  private check?: NodeJS.Timeout;
  private stopped = false;

  constructor(private readonly prisma: PrismaService, @Inject(ENV) private readonly env: Env) {}

  onModuleInit() {
    return this.listen();
  }

  async onApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.retry);
    clearTimeout(this.check);
    await this.client?.end().catch(() => undefined);
  }

  /** Runs when another copy calls `tell`. */
  hear<T>(topic: string, listener: (body: T) => void) {
    this.listeners.set(topic, listener);
  }

  /** Answers other copies' questions. Return null at once when this copy isn't the one to answer. */
  answer<T>(topic: string, answerer: (body: T) => Promise<unknown> | null) {
    this.answerers.set(topic, answerer);
  }

  /** Tells every other copy. */
  tell(topic: string, body: unknown) {
    this.send({ from: this.id, kind: 'tell', topic, body }).catch((e: Error) => this.log.warn(`Other copies weren't told about ${topic}: ${e.message}`));
  }

  /** Asks the other copies. The one that can answer says so at once, then has `timeoutMs` to do it. */
  ask<T>(topic: string, body: unknown, timeoutMs = 20_000): Promise<T> {
    const id = randomUUID();
    return new Promise<T>((resolve, reject) => {
      const end = (then: () => void) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        then();
      };
      const late = () => end(() => reject(new NobodyAnswered(`No copy answered ${topic}.`)));
      let timer = setTimeout(late, TAKE_MS);
      this.waiting.set(id, {
        taken: () => {
          clearTimeout(timer);
          timer = setTimeout(late, timeoutMs);
        },
        resolve: (v) => end(() => resolve(v as T)),
        reject: (e) => end(() => reject(e)),
      });
      this.send({ from: this.id, kind: 'ask', topic, id, body }).catch((e: Error) => this.waiting.get(id)?.reject(e));
    });
  }

  private async send(m: Message) {
    const text = JSON.stringify(m);
    if (Buffer.byteLength(text) > LARGEST) throw new Error('That is too much to pass between copies.');
    await this.prisma.$executeRaw`SELECT pg_notify(${CHANNEL}, ${text})`;
  }

  private async listen() {
    if (this.stopped) return;
    const client = new Client({ connectionString: this.env.DATABASE_URL, keepAlive: true, connectionTimeoutMillis: CONNECT_MS });
    let over = false;
    const lost = (e?: Error) => {
      if (over) return;
      over = true;
      clearTimeout(this.check);
      client.end().catch(() => undefined);
      if (this.stopped) return;
      this.log.warn(`Lost touch with other copies, trying again: ${e?.message ?? 'the connection closed'}`);
      this.retry = setTimeout(() => void this.listen(), 2_000);
    };
    client.on('error', lost);
    client.on('end', () => lost());
    client.on('notification', (n) => this.receive(n.payload));
    this.client = client;
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
    } catch (e) {
      return lost(e as Error);
    }
    // Shutting down can overtake the lines above.
    if (this.stopped) return void client.end().catch(() => undefined);
    this.check = setTimeout(() => this.log.error('Copies of the API can’t hear each other. DATABASE_URL must be the direct address of the database, not a pooled one.'), CHECK_MS);
    this.check.unref();
    this.send({ from: this.id, kind: 'check' }).catch(() => undefined);
  }

  private receive(text: string | undefined) {
    let m: Message;
    try {
      m = JSON.parse(text ?? '') as Message;
    } catch {
      return;
    }
    if (m.from === this.id) return clearTimeout(this.check);
    if (m.to && m.to !== this.id) return;
    try {
      if (m.kind === 'tell') return this.listeners.get(m.topic!)?.(m.body as never);
      if (m.kind === 'ask') return this.reply(m);
    } catch (e) {
      return this.log.warn(`${m.topic} from another copy failed: ${(e as Error).message}`);
    }
    const w = this.waiting.get(m.id ?? '');
    if (m.kind === 'taken') w?.taken();
    else if (m.kind === 'answer') w?.resolve(m.body);
    else if (m.kind === 'failed') w?.reject(new Error(String(m.body)));
  }

  private reply({ from: to, id, topic, body }: Message) {
    const work = this.answerers.get(topic!)?.(body as never);
    if (!work) return;
    const back = (kind: Message['kind'], b?: unknown) => this.send({ from: this.id, to, id, kind, body: b });
    // Said first and waited for, so the answer can't overtake it.
    const taken = back('taken');
    work
      .then((answer) => taken.then(() => back('answer', answer)), (e: Error) => taken.then(() => back('failed', e.message.slice(0, 500))))
      .catch((e: Error) => this.log.warn(`An answer about ${topic} was lost: ${e.message}`));
  }
}
