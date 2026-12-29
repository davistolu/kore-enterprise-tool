import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { describe, expect, it } from 'vitest';
import { Public } from '../../src/common/decorators/access.decorators';
import { whoFor } from '../../src/infrastructure/throttle/who';

class Routes {
  usual() {}
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  strict() {}
  @Public()
  open() {}
}
const at = (name: 'usual' | 'strict' | 'open') => ({ getHandler: () => Routes.prototype[name], getClass: () => Routes }) as unknown as ExecutionContext;
const from = (cookie?: string) => ({ ip: '203.0.113.7', headers: { cookie } });

describe('who a request counts against', () => {
  it('counts signed-in people separately, even from one address', () => {
    const a = whoFor(from('__Host-ke_session=aaa'), at('usual'));
    expect(a).not.toBe(whoFor(from('x=1; __Host-ke_session=bbb'), at('usual')));
    expect(a).not.toContain('aaa');
  });

  it('goes by address for everyone else, and on open or stricter routes', () => {
    expect(whoFor(from(), at('usual'))).toBe('203.0.113.7');
    expect(whoFor(from('__Host-ke_session=made-up'), at('strict'))).toBe('203.0.113.7');
    expect(whoFor(from('__Host-ke_session=made-up'), at('open'))).toBe('203.0.113.7');
  });
});
