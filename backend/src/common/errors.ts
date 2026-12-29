import { HttpException, HttpStatus } from '@nestjs/common';

export type FieldErrors = Record<string, string>;

/** An expected failure with a message that is safe and useful to show to the person. */
export class AppError extends HttpException {
  constructor(status: HttpStatus, readonly code: string, message: string, readonly fields?: FieldErrors) {
    super(message, status);
  }
}

export const notFound = (what: string) => new AppError(HttpStatus.NOT_FOUND, 'not_found', `We couldn't find that ${what}.`);
export const conflict = (message: string, fields?: FieldErrors) => new AppError(HttpStatus.CONFLICT, 'conflict', message, fields);
export const invalid = (message: string, fields?: FieldErrors) => new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'invalid', message, fields);
export const forbidden = (message = "You don't have access to do this.") => new AppError(HttpStatus.FORBIDDEN, 'forbidden', message);
export const signedOut = (message = 'Please sign in to continue.') => new AppError(HttpStatus.UNAUTHORIZED, 'signed_out', message);
