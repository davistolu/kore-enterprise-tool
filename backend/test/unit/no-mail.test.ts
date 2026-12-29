import { expect, it, vi } from 'vitest';
import { NoMailer } from '../../src/infrastructure/mail/mailer';
import { AccountEmails } from '../../src/modules/auth/account-emails';

it('leaves a link an administrator handed out alone when there is no email service', async () => {
  const handlers = new Map<string, (...a: unknown[]) => Promise<void>>();
  const events = { on: (event: string, _name: string, run: (...a: unknown[]) => Promise<void>) => void handlers.set(event, run) };
  new AccountEmails(events as never, new NoMailer(), {} as never, {} as never).onModuleInit();
  const tx = { user: { findUnique: vi.fn() }, userToken: { deleteMany: vi.fn(), create: vi.fn() } };
  await handlers.get('user.password_reset_requested')!({ userId: 'x' }, {}, tx);
  expect(tx.userToken.deleteMany).not.toHaveBeenCalled();
  expect(tx.userToken.create).not.toHaveBeenCalled();
});
