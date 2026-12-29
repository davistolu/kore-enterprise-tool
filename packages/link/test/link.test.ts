import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { acceptLink, LinkClient, type LinkSession, newKeyPair, proveLink } from '../src';

const ID = '0199a0c0-0000-7000-8000-000000000001';
const mine = newKeyPair();
const server = newKeyPair();
let http: Server;
let wss: WebSocketServer;
let url: string;
let allowed: string[] | null;
let accepted: LinkSession[];
let onAccept: (s: LinkSession) => void;

beforeEach(async () => {
  allowed = [mine.publicKey];
  accepted = [];
  onAccept = () => undefined;
  http = createServer();
  wss = new WebSocketServer({ server: http });
  wss.on('connection', (ws) => {
    acceptLink(ws, { service: 'test', keysOf: async () => allowed, privateKey: server.privateKey }).then(({ session }) => {
      accepted.push(session);
      onAccept(session);
    }, () => undefined);
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterEach(() => {
  for (const c of wss.clients) c.terminate();
  http.close();
});
const who = (extra = {}) => ({ service: 'test', id: ID, privateKey: mine.privateKey, serverPublicKey: server.publicKey, ...extra });

it('connects with the right key and answers requests both ways', async () => {
  onAccept = (s) => s.listen({ ask: async (t, b) => ({ t, b }) });
  const session = await proveLink(new WebSocket(url), who());
  expect(await session.ask('hello', 1)).toEqual({ t: 'hello', b: 1 });
  session.listen({ ask: async () => 'pong' });
  expect(await accepted[0].ask('ping')).toBe('pong');
});

it('passes on a refusal as an error', async () => {
  onAccept = (s) => s.listen({ ask: async () => { throw new Error('Not today.'); } });
  const session = await proveLink(new WebSocket(url), who());
  await expect(session.ask('hello')).rejects.toThrow('Not today.');
});

it('refuses another key, a revoked peer, and a signature made for another service', async () => {
  await expect(proveLink(new WebSocket(url), who({ privateKey: newKeyPair().privateKey }))).rejects.toMatchObject({ code: 4401 });
  await expect(proveLink(new WebSocket(url), who({ service: 'other' }))).rejects.toMatchObject({ code: 4401 });
  allowed = null;
  await expect(proveLink(new WebSocket(url), who())).rejects.toMatchObject({ code: 4401 });
  expect(accepted).toHaveLength(0);
});

it('refuses a server that cannot prove itself', async () => {
  await expect(proveLink(new WebSocket(url), who({ serverPublicKey: newKeyPair().publicKey }))).rejects.toMatchObject({ code: 4403 });
});

it('a recorded sign-in does not work again', async () => {
  const recorded: string[] = [];
  const ws = new WebSocket(url);
  const send = ws.send.bind(ws);
  ws.send = ((d: string) => { recorded.push(d); send(d); }) as typeof ws.send;
  await proveLink(ws, who());
  const thief = new WebSocket(url);
  thief.on('message', () => thief.send(recorded[0]));
  const [code] = (await once(thief, 'close')) as [number];
  expect(code).toBe(4401);
});

it('closes when a message is repeated', async () => {
  const seen = vi.fn();
  onAccept = (s) => s.listen({ tell: seen });
  const ws = new WebSocket(url);
  const session = await proveLink(ws, who());
  session.tell('open-door');
  ws.send(JSON.stringify({ n: 1, t: 'open-door' }));
  const [code] = (await once(ws, 'close')) as [number];
  expect(code).toBe(4409);
  expect(seen).toHaveBeenCalledTimes(1);
});

it('keeps a message sent straight after the welcome', async () => {
  onAccept = (s) => void s.tell('first');
  for (let i = 0; i < 20; i++) {
    const got = new Promise((resolve) => void proveLink(new WebSocket(url), who()).then((s) => s.listen({ tell: resolve })));
    expect(await got).toBe('first');
  }
});

it('reconnects by itself, and fails waiting requests when the link drops', async () => {
  const opened = vi.fn();
  const client = new LinkClient({ url, identity: who, onOpen: opened, minWaitMs: 10 });
  client.start();
  await vi.waitFor(() => expect(client.status).toBe('CONNECTED'));
  onAccept = () => undefined;
  accepted[0].listen({ ask: () => new Promise(() => undefined) });
  const waiting = client.session!.ask('slow');
  for (const c of wss.clients) c.terminate();
  await expect(waiting).rejects.toThrow('closed');
  await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(2));
  expect(client.status).toBe('CONNECTED');
  client.stop();
});
