import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ids } from './support/fake-cloud';
import { Office, until } from './support/office';

let o: Office;
beforeEach(async () => void (o = await Office.create()));
afterEach(() => o.close());

const by = { id: ids.hr, name: 'Hauwa' };
const job = (id: string) => o.server.printing.list().find((j) => j.id === id);
const state = (id: string, s: string) => until(`job to be ${s}`, () => job(id)?.state === s);
const told = (id: string) => o.cloud.of('print.changed').map((e) => e.data as { jobId: string; status: string; simulated: boolean }).filter((d) => d.jobId === id).map((d) => d.status);
const kept = () => readdirSync(path.join(o.dir, 'print'));

describe('printing', () => {
  it('fetches the pictures, prints them, tells the cloud and keeps no copy', async () => {
    const id = o.print('ID card for Ada');
    await state(id, 'COMPLETED');
    await until('cloud told', () => told(id).length === 2);
    expect(told(id)).toEqual(['PROCESSING', 'COMPLETED']);
    expect(o.cloud.of('print.changed')[0].data).toMatchObject({ simulated: true });
    expect(readFileSync(path.join(o.dir, 'bridge', 'printed', `${id}-front.png`)).equals(o.cloud.pictures.get(`${id}-FRONT`)!)).toBe(true);
    expect(kept()).toEqual([]);
  });

  it('prints a job it already has when the internet goes down', async () => {
    await o.server.bridge.command('simulate.state', 'sim:printer', { state: 'OFFLINE' });
    const id = o.print('ID card for Ada');
    await until('waiting for the printer', () => job(id)?.detail?.includes('printer'));
    expect(kept()).toHaveLength(2);
    await o.cloud.stop();
    await o.server.bridge.command('simulate.state', 'sim:printer', { state: 'READY' });
    await state(id, 'COMPLETED');
    await o.cloud.start();
    await until('cloud told', () => told(id).length === 2);
  });

  it('reports a printer that fails half way, and never prints the card again by itself', async () => {
    const id = o.print('ID card for Ada');
    await state(id, 'PRINTING');
    await new Promise((r) => setTimeout(r, 300));
    await o.device('sim:printer', { name: 'simulate.state', args: { state: 'ERROR' } });
    await state(id, 'FAILED');
    await o.device('sim:printer', { name: 'simulate.state', args: { state: 'READY' } });
    const next = o.print('ID card for Bola');
    await state(next, 'COMPLETED');
    expect(job(id)).toMatchObject({ state: 'FAILED', detail: 'The printer stopped before the card was finished.' });
    await until('cloud told', () => told(id).length === 2);
    expect(told(id)).toEqual(['PROCESSING', 'FAILED']);
  });

  it('asks for a person to look when it was switched off in the middle', async () => {
    const id = o.print('ID card for Ada');
    await state(id, 'PRINTING');
    o.stopServer();
    await o.startServer();
    expect(job(id)).toMatchObject({ state: 'FAILED', detail: expect.stringContaining('switched off') });
    await until('cloud told', () => told(id).includes('FAILED'));
    expect(kept()).toEqual([]);
  });

  it('refuses a damaged picture', async () => {
    const id = o.print('ID card for Ada');
    o.cloud.pictures.set(`${id}-BACK`, Buffer.alloc(300_000, 1));
    await until('noticed', () => job(id)?.detail?.includes('damaged'));
    expect(existsSync(path.join(o.dir, 'bridge', 'printed'))).toBe(false);
  });

  it('cancels only what hasn’t started, from here or from the cloud', async () => {
    await o.server.bridge.command('simulate.state', 'sim:printer', { state: 'OFFLINE' });
    const [here, there] = [o.print('ID card for Ada'), o.print('ID card for Bola')];
    await until('both', () => job(here) && job(there));
    await o.signIn();
    expect((await o.call('POST', `/print-jobs/${here}/cancel`)).status).toBe(204);
    expect((await o.call('POST', `/print-jobs/${here}/cancel`)).status).toBe(409);
    o.cloud.put('printJob', there, null);
    await state(there, 'CANCELLED');
    await until('cloud told', () => told(here).length === 1);
    expect(told(here)).toEqual(['CANCELLED']);
    expect(told(there)).toEqual([]);
    expect(() => o.server.printing.cancel(by, there)).toThrow('already finished');
  });
});
