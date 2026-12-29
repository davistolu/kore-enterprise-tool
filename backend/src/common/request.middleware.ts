import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { RequestContext } from './context/request-context';

const log = new Logger('Http');

/** Gives each request an ID and a context, and logs the outcome. Query strings and bodies are never logged. */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  const requestId = randomUUID();
  const started = Date.now();
  res.setHeader('X-Request-Id', requestId);
  res.on('finish', () => {
    if (process.env.NODE_ENV !== 'test') log.log(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Date.now() - started}ms ${requestId}`);
  });
  RequestContext.run({ requestId, ip: req.ip, userAgent: req.get('user-agent')?.slice(0, 300) }, next);
}

/**
 * Blocks cross-site changes. Browsers can't add a custom header to a cross-site request without permission,
 * and they always send Origin on one, so both are checked on top of the SameSite=Strict cookie.
 */
export function crossSiteGuard(webUrl: string) {
  const allowed = new URL(webUrl).origin;
  return (req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (req.get('x-requested-with') === 'kore-enterprise' && (!origin || origin === allowed)) return next();
    res.status(403).json({ error: { code: 'cross_site', message: 'This request did not come from Korè Enterprise.' } });
  };
}
