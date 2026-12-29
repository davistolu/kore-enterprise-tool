import { afterEach, expect, it, vi } from 'vitest';
import { api, LARGEST_SEND } from '@kore/ui/services/api';

const calls: { headers: Record<string, string>; form: FormData }[] = [];
const answer = (fail: (n: number) => boolean = () => false) =>
  vi.stubGlobal('fetch', async (_: string, o: { headers: Record<string, string>; body: FormData }) => {
    calls.push({ headers: o.headers, form: o.body });
    if (fail(calls.length)) throw new TypeError('network');
    return { ok: true, text: async () => '{"id":"1"}' };
  });
afterEach(() => { calls.length = 0; vi.unstubAllGlobals(); });

const form = (size: number) => {
  const f = new FormData();
  f.append('title', 'Plan');
  f.append('file', new File([new Uint8Array(size)], 'Plan.pdf', { type: 'application/pdf' }));
  return f;
};

it('sends a small file in one go', async () => {
  answer();
  await api.post('/documents', form(1000));
  expect(calls).toHaveLength(1);
  expect(calls[0].headers).not.toHaveProperty('X-Upload-Id');
});

it('sends a large file in pieces, with the rest of the form on the last one', async () => {
  answer();
  const size = LARGEST_SEND * 2 + 5;
  expect(await api.post('/documents', form(size))).toEqual({ id: '1' });
  expect(calls.map((c) => c.headers['X-Upload-Piece'])).toEqual(['1/3', '2/3', '3/3']);
  expect(new Set(calls.map((c) => c.headers['X-Upload-Id'])).size).toBe(1);
  expect(calls.map((c) => (c.form.get('file') as File).size)).toEqual([LARGEST_SEND, LARGEST_SEND, 5]);
  expect(calls.map((c) => c.form.get('title'))).toEqual([null, null, 'Plan']);
});

it('tries a piece once more after a break in the connection', async () => {
  answer((n) => n === 1);
  await api.post('/documents', form(LARGEST_SEND + 1));
  expect(calls.map((c) => c.headers['X-Upload-Piece'])).toEqual(['1/2', '1/2', '2/2']);
});
