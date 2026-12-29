import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Env } from '../../src/config/env';
import { FileStore, S3Files, StorageDown } from '../../src/infrastructure/storage/file-store';
import { HealthController } from '../../src/modules/health/health.module';

let s3: Server;
let answer: { status: number; code: string };
const files = () => new S3Files({ S3_BUCKET: 'b', S3_REGION: 'eu-central-1', S3_ENDPOINT: `http://127.0.0.1:${(s3.address() as AddressInfo).port}`, S3_ACCESS_KEY_ID: 'my-key-id', S3_SECRET_ACCESS_KEY: 'my-secret' } as Env);
beforeAll(async () => {
  s3 = createServer((req, res) => {
    req.resume().on('end', () => res.writeHead(answer.status, { 'content-type': 'application/xml' }).end(`<?xml version="1.0"?><Error><Code>${answer.code}</Code><Message>my-key-id</Message></Error>`));
  });
  await new Promise<void>((r) => void s3.listen(0, '127.0.0.1', r));
});
afterAll(() => {
  s3.closeAllConnections();
  s3.close();
});

it.each([
  [403, 'InvalidAccessKeyId', 'refused the key'], [403, 'SignatureDoesNotMatch', 'refused the key'], [403, 'AccessDenied', "isn't allowed"],
  [404, 'NoSuchBucket', 'no bucket'], [301, 'PermanentRedirect', 'another region'], [400, 'AuthorizationHeaderMalformed', 'another region'], [400, 'Odd', '(Odd)'],
])('S3 answering %i %s: the person gets a plain message and the health page the reason', async (status, code, reason) => {
  answer = { status, code };
  const e = await files().put('a/b.jpg', Buffer.from('x'), 'image/jpeg').catch((x: unknown) => x as StorageDown);
  expect(e).toBeInstanceOf(StorageDown);
  expect((e as StorageDown).message).toMatch(/^Files can't be saved/);
  const shown = await new HealthController({} as never, {} as never, files()).checkFiles().catch((x: Error) => x.message);
  expect(shown).toContain(reason);
  expect(shown).not.toContain('my-');
});

it('still treats a missing file as missing, and passes when files come back', async () => {
  answer = { status: 404, code: 'NoSuchKey' };
  expect(await files().get('a/b.jpg')).toBeNull();
  const kept = new Map<string, Buffer>();
  const memory: FileStore = { put: async (k, b) => void kept.set(k, b), get: async (k) => kept.get(k) ?? null, remove: async (k) => void kept.delete(k) };
  expect(await new HealthController({} as never, {} as never, memory).checkFiles()).toEqual({ status: 'ok' });
  expect(kept.size).toBe(0);
});
