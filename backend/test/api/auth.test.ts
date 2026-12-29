import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totpCode, totpStep } from '../../src/common/utils/crypto';
import { linkToken, PASSWORD, World } from '../support/world';

let w: World;
beforeAll(async () => void (w = await World.create()));
afterAll(() => w.close());

const signIn = (email: string, password: string) => w.agent().post('/api/v1/auth/sign-in').send({ email, password });

describe('signing in and out', () => {
  it('sets an HttpOnly, SameSite=Strict cookie and never returns the token', async () => {
    const u = await w.user('employee');
    const res = await signIn(u.email, PASSWORD).expect(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(res.body).toEqual({ next: 'signed_in' });
  });

  it('ends the session on the server when signing out', async () => {
    const u = await w.user('employee');
    const res = await signIn(u.email, PASSWORD);
    const cookie = String(res.headers['set-cookie']).split(';')[0];
    const call = () => w.agent().get('/api/v1/auth/me').set('Cookie', cookie);
    expect((await call().expect(200)).body.email).toBe(u.email);
    await w.agent().post('/api/v1/auth/sign-out').set('Cookie', cookie).expect(204);
    await call().expect(401);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const u = await w.user('employee');
    const a = await signIn(u.email, 'wrong').expect(401);
    const b = await signIn('nobody@test.example', 'wrong').expect(401);
    expect(a.body.error).toEqual(b.body.error);
  });

  it('locks the account after five wrong passwords', async () => {
    const u = await w.user('employee');
    for (let i = 0; i < 5; i++) await signIn(u.email, 'wrong').expect(401);
    expect((await signIn(u.email, PASSWORD).expect(429)).body.error.code).toBe('locked');
  });

  it('refuses an expired or idle session', async () => {
    const u = await w.user('employee');
    const agent = await w.signIn(u.email);
    await w.prisma.session.updateMany({ where: { userId: u.id }, data: { lastSeenAt: new Date(Date.now() - 2 * 3_600_000) } });
    await agent.get('/api/v1/auth/me').expect(401);
  });

  it('never returns the password hash or two-step secret', async () => {
    const res = await (await w.as('super_admin')).get('/api/v1/auth/me').expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/hash|secret/i);
  });
});

describe('cross-site protection', () => {
  it('refuses changes without the app header or from another site', async () => {
    const agent = await w.as('employee');
    await agent.post('/api/v1/auth/sign-out').set('X-Requested-With', '').expect(403);
    await agent.post('/api/v1/auth/sign-out').set('Origin', 'https://evil.example').expect(403);
    await agent.get('/api/v1/auth/me').expect(200);
  });
});

describe('password links', () => {
  it('resets the password once, signs out other devices and tells the owner', async () => {
    const u = await w.user('employee');
    const old = await w.signIn(u.email);
    await w.agent().post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(204);
    await w.settle();
    const token = linkToken(w.mails, u.email);
    const reset = (password: string) => w.agent().post('/api/v1/auth/reset-password').send({ token, password });
    await reset('short').expect(422);
    await reset('Quiet-Harbour-88').expect(204);
    await reset('Another-Harbour-88').expect(410);
    await old.get('/api/v1/auth/me').expect(401);
    await signIn(u.email, 'Quiet-Harbour-88').expect(200);
    await w.settle();
    expect(w.mails.filter((m) => m.to === u.email).at(-1)?.subject).toBe('Your password was changed');
  });

  it('says nothing about unknown addresses', async () => {
    const before = w.mails.length;
    await w.agent().post('/api/v1/auth/forgot-password').send({ email: 'nobody@test.example' }).expect(204);
    await w.settle();
    expect(w.mails.length).toBe(before);
  });

  it('does not accept a reset link for activation', async () => {
    const u = await w.user('employee');
    await w.agent().post('/api/v1/auth/forgot-password').send({ email: u.email });
    await w.settle();
    await w.agent().post('/api/v1/auth/activate').send({ token: linkToken(w.mails, u.email), password: 'Quiet-Harbour-88' }).expect(410);
  });
});

describe('changing a password', () => {
  it('needs the current one and keeps only this device signed in', async () => {
    const u = await w.user('employee');
    const [here, elsewhere] = [await w.signIn(u.email), await w.signIn(u.email)];
    await here.post('/api/v1/auth/change-password').send({ currentPassword: 'wrong', newPassword: 'Quiet-Harbour-88' }).expect(422);
    await here.post('/api/v1/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'Quiet-Harbour-88' }).expect(204);
    await here.get('/api/v1/auth/me').expect(200);
    await elsewhere.get('/api/v1/auth/me').expect(401);
  });
});

describe('two-step sign-in', () => {
  it('needs a fresh code after the password', async () => {
    const u = await w.user('employee');
    const agent = await w.signIn(u.email);
    const { secret } = (await agent.post('/api/v1/auth/two-step/setup').expect(200)).body;
    const step = totpStep();
    await agent.post('/api/v1/auth/two-step/enable').send({ code: totpCode(secret, step - 1) }).expect(204);

    const next = w.agent();
    expect((await next.post('/api/v1/auth/sign-in').send({ email: u.email, password: PASSWORD }).expect(200)).body).toEqual({ next: 'code' });
    await next.get('/api/v1/auth/me').expect(401);
    await next.post('/api/v1/auth/sign-in/code').send({ code: totpCode(secret, step - 1) }).expect(422);
    await next.post('/api/v1/auth/sign-in/code').send({ code: totpCode(secret, step) }).expect(204);
    await next.get('/api/v1/auth/me').expect(200);
  });
});
