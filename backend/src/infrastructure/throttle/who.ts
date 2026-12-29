import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { ACCESS_KEY, type AccessRule } from '../../common/decorators/access.decorators';
import { sha256 } from '../../common/utils/crypto';

/** What the throttler's decorator stores on a route with its own, stricter limit. */
const OWN_LIMIT = 'THROTTLER:LIMITdefault';

/**
 * Who a request counts against. Behind the website's address everyone can seem to come from the same place, so a
 * signed-in person has a count of their own. Signing in, other open routes and those with a stricter limit go by address,
 * because there a made-up cookie would be a way round it.
 */
export function whoFor(req: Record<string, unknown>, context: ExecutionContext): string {
  const { ip, headers } = req as unknown as Request;
  const places = [context.getHandler(), context.getClass()];
  const open = places.some((t) => (Reflect.getMetadata(ACCESS_KEY, t) as AccessRule | undefined)?.kind === 'public');
  const strict = open || places.some((t) => Reflect.hasMetadata(OWN_LIMIT, t));
  const session = strict ? undefined : /(?:^|;\s*)(?:__Host-)?ke_session=([^;]+)/.exec(headers.cookie ?? '')?.[1];
  return session ? `session:${sha256(session)}` : (ip ?? 'unknown');
}
