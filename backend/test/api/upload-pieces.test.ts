import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UploadPieces } from '../../src/infrastructure/uploads/upload-pieces';
import { type Agent, World } from '../support/world';

const MB = 1024 * 1024;
let a: World;
let b: World;
let email: string;
let hr: Agent;
let folderId: string;
beforeAll(async () => {
  a = await World.create({ listen: true });
  b = await a.copy();
  ({ email } = await a.user('hr_admin'));
  hr = await a.signIn(email);
  folderId = (await hr.post('/api/v1/folders').send({ name: 'Large files' }).expect(201)).body.id;
});
afterAll(() => Promise.all([a.close(), b.close()]));

const pdf = (size: number) => Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(size)]);
const split = (f: Buffer, size = 4 * MB) => Array.from({ length: Math.ceil(f.length / size) }, (_, i) => f.subarray(i * size, (i + 1) * size));
const send = (agent: Agent, id: string, part: string, data: Buffer, fields: Record<string, string> = {}) => {
  const r = agent.post('/api/v1/documents').set('X-Upload-Id', id).set('X-Upload-Piece', part);
  for (const [k, v] of Object.entries(fields)) void r.field(k, v);
  return r.attach('file', data, 'Plan.pdf');
};
const about = () => ({ title: 'Plan', classification: 'INTERNAL', folderId });

describe('a file sent in pieces', () => {
  it('arrives whole when each piece reaches a different copy, and comes back the same', async () => {
    const other = await b.signIn(email);
    const file = pdf(9 * MB);
    const [one, two, three] = split(file);
    const id = randomUUID();
    await send(hr, id, '1/3', one).expect(202);
    await send(other, id, '2/3', two).expect(202);
    // Sent twice after a broken connection.
    await send(hr, id, '2/3', two).expect(202);
    const made = (await send(other, id, '3/3', three, about()).expect(201)).body.id as string;
    expect(await a.prisma.uploadPiece.count({ where: { uploadId: id } })).toBe(0);
    const back = await hr.get(`/api/v1/documents/${made}/file`).buffer().parse((res, done) => {
      const parts: Buffer[] = [];
      res.on('data', (d: Buffer) => parts.push(d)).on('end', () => done(null, Buffer.concat(parts)));
    });
    expect(back.status).toBe(200);
    expect(file.equals(back.body as Buffer)).toBe(true);
    expect(back.headers['content-length']).toBeUndefined();
  });

  it('can be as large as 100 MB', async () => {
    const file = pdf(100 * MB - 9);
    const parts = split(file);
    const id = randomUUID();
    for (const [i, p] of parts.slice(0, -1).entries()) await send(hr, id, `${i + 1}/${parts.length}`, p).expect(202);
    const made = (await send(hr, id, `${parts.length}/${parts.length}`, parts.at(-1)!, about()).expect(201)).body.id as string;
    const back = await hr.get(`/api/v1/documents/${made}/file`).buffer().parse((res, done) => {
      const got: Buffer[] = [];
      res.on('data', (d: Buffer) => got.push(d)).on('end', () => done(null, Buffer.concat(got)));
    });
    expect(file.equals(back.body as Buffer)).toBe(true);
  });

  it('is refused when a piece is missing, someone else sent it, or it is too large', async () => {
    const id = randomUUID();
    const [one, two] = split(pdf(5 * MB));
    await send(hr, id, '2/2', two, about()).expect(422);
    await send(hr, id, '1/2', one).expect(202);
    const other = await a.as('hr_admin');
    await send(other, id, '2/2', two, about()).expect(422);
    await send(hr, 'nonsense', '1/2', randomBytes(10)).expect(422);
    await send(hr, id, '3/2', randomBytes(10)).expect(422);
    const big = randomUUID();
    const piece = Buffer.alloc(51 * MB);
    await send(hr, big, '1/2', piece).expect(202);
    const r = await send(hr, big, '2/2', piece, about()).expect(422);
    expect(r.body.error.message).toContain('100 MB');
    expect(await a.prisma.uploadPiece.count({ where: { uploadId: big } })).toBe(0);
  });

  it('needs the same permission as the whole file', async () => {
    const nobody = await a.as({});
    await send(nobody, randomUUID(), '1/2', randomBytes(10)).expect(403);
    await a.agent().post('/api/v1/documents').set('X-Upload-Id', randomUUID()).set('X-Upload-Piece', '1/2').attach('file', randomBytes(10), 'x.pdf').expect(401);
  });

  it('is forgotten after an hour if it is never finished', async () => {
    const id = randomUUID();
    await send(hr, id, '1/2', randomBytes(10)).expect(202);
    const pieces = a.app.get(UploadPieces);
    await pieces.tidy();
    expect(await a.prisma.uploadPiece.count({ where: { uploadId: id } })).toBe(1);
    await pieces.tidy(Date.now() + 61 * 60_000);
    expect(await a.prisma.uploadPiece.count({ where: { uploadId: id } })).toBe(0);
  });
});
