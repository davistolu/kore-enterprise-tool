import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../../generated/prisma/client';
import { RequestContext } from '../context/request-context';
import { AppError, type FieldErrors } from '../errors';

interface Problem {
  status: number;
  code: string;
  message: string;
  fields?: FieldErrors;
}

function fromPrisma(e: Prisma.PrismaClientKnownRequestError): Problem | null {
  if (e.code === 'P2002') return { status: 409, code: 'conflict', message: 'Another record already uses one of these details.' };
  if (e.code === 'P2003') return { status: 409, code: 'in_use', message: 'This is linked to other records, so it can’t be changed that way.' };
  if (e.code === 'P2025') return { status: 404, code: 'not_found', message: "We couldn't find that record." };
  return null;
}

const HTTP_MESSAGES: Record<number, string> = {
  400: 'Some of the details were not understood.',
  404: "We couldn't find that.",
  413: 'That file is too large.',
  429: 'Too many attempts. Please wait a minute and try again.',
};

/** Every failure leaves the API in one shape. Unexpected errors are logged in full but never described to the caller. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');

  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = RequestContext.get()?.requestId;
    const p = this.describe(error);
    if (p.status >= 500) this.log.error(`[${requestId}] ${error instanceof Error ? error.stack : String(error)}`);
    if (res.headersSent) return;
    res.status(p.status).json({ error: { code: p.code, message: p.message, fields: p.fields }, requestId });
  }

  private describe(error: unknown): Problem {
    if (error instanceof AppError) return { status: error.getStatus(), code: error.code, message: error.message, fields: error.fields };
    if (error instanceof HttpException) {
      const status = error.getStatus();
      return { status, code: `http_${status}`, message: HTTP_MESSAGES[status] ?? error.message };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      const known = fromPrisma(error);
      if (known) return known;
    }
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, code: 'server_error', message: 'Something went wrong on our side. Please try again.' };
  }
}
