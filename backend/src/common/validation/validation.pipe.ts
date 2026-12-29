import { type Type, type ValidationError, ValidationPipe } from '@nestjs/common';
import { type FieldErrors, invalid } from '../errors';

function flatten(errors: ValidationError[], prefix = ''): FieldErrors {
  const out: FieldErrors = {};
  for (const e of errors) {
    const path = prefix ? `${prefix}.${e.property}` : e.property;
    const first = e.constraints && Object.entries(e.constraints);
    if (first?.length) out[path] = first.find(([k]) => k === 'whitelistValidation') ? 'This field is not accepted.' : first[first.length - 1][1];
    if (e.children?.length) Object.assign(out, flatten(e.children, path));
  }
  return out;
}

/** Unknown fields are refused rather than ignored, so a caller can't slip in something like a role. */
export const appValidationPipe = (expectedType?: Type<unknown>) =>
  new ValidationPipe({
    expectedType,
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    exceptionFactory: (errors) => invalid('Please check the highlighted fields.', flatten(errors)),
  });
