import { expect, it, vi } from 'vitest';
import { ApiError } from '@kore/ui/services/api';
import { problemWith, sendAll, titleFrom, toSend } from './files-field';

const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);
const three = ['a.pdf', 'b.zip', 'c.pdf'].map((n) => ({ file: file(n), title: n }));

it('starts each title from the file name', () => {
  expect(['Site_plan.pdf', 'Backup.tar.gz', 'v1.2 notes.txt', '.zip'].map(titleFrom)).toEqual(['Site plan', 'Backup', 'v1.2 notes', '.zip']);
});

it('says what is wrong with a file before it is sent', () => {
  expect(['a.pdf', 'a.ZIP', 'a.rar', 'a.7z', 'a.tar.gz', 'a.tgz'].map((n) => problemWith(file(n)))).toEqual(Array(6).fill(undefined));
  expect(problemWith(file('run.exe'))).toContain('isn’t accepted');
  expect(problemWith(file('a.pdf', 0))).toContain('empty');
  expect(problemWith(file('a.zip', 100 * 1024 * 1024 + 1))).toContain('100 MB');
  const r = toSend.safeParse([three[0], { file: file('run.exe'), title: 'Run' }]);
  expect(r.error?.issues.map((i) => i.path)).toEqual([[1, 'title']]);
  expect(toSend.safeParse([]).success).toBe(false);
  expect(toSend.safeParse(Array(21).fill(three[0])).success).toBe(false);
});

it('carries on past a refused file and keeps only that one', async () => {
  const send = vi.fn(async (f: { title: string }) => { if (f.title === 'b.zip') throw new ApiError(422, 'invalid', 'No', { file: 'Damaged.' }); return { id: f.title }; });
  expect(await sendAll(three, send)).toEqual({ ids: ['a.pdf', 'c.pdf'], left: [{ ...three[1], problem: 'Damaged.' }] });
});

it('stops when the connection goes, keeping everything not yet added', async () => {
  const lost = new ApiError(0, 'offline', 'Offline');
  const send = vi.fn(async (_: unknown, i: number) => { if (i === 1) throw lost; return { id: String(i) }; });
  expect(await sendAll(three, send)).toEqual({ ids: ['0'], left: three.slice(1), error: lost });
  expect(send).toHaveBeenCalledTimes(2);
});
