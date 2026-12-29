import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsEnum, IsInt, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';

/**
 * One decorator per kind of field: trims and converts the value, validates it with a plain message, and
 * documents it in Swagger. Optional text accepts "" or null, both meaning "clear this".
 */
interface Base {
  optional?: boolean;
  description?: string;
}

const presence = (o: Base, api: object) =>
  o.optional ? [IsOptional(), ApiPropertyOptional({ description: o.description, nullable: true, ...api })] : [ApiProperty({ description: o.description, ...api })];

const tidy = (optional?: boolean) =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const v = value.trim();
    return optional && v === '' ? null : v;
  });

export const Text = (o: Base & { min?: number; max?: number; example?: string } = {}) =>
  applyDecorators(
    ...presence(o, { type: String, maxLength: o.max ?? 200, example: o.example }),
    tidy(o.optional),
    IsString({ message: 'Enter some text.' }),
    ...(o.optional ? [] : [MinLength(o.min ?? 1, { message: o.min ? `Use at least ${o.min} characters.` : 'This is required.' })]),
    MaxLength(o.max ?? 200, { message: `Use ${o.max ?? 200} characters or fewer.` }),
  );

/** Short reference such as LAG-HQ. Stored in capitals. */
export const Code = (o: Base = {}) =>
  applyDecorators(
    ...presence(o, { type: String, example: 'LAG-HQ' }),
    Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)),
    Matches(/^[A-Z0-9][A-Z0-9-]{1,19}$/, { message: 'Use 2 to 20 letters, numbers or dashes.' }),
  );

export const Email = (o: Base = {}) =>
  applyDecorators(
    ...presence(o, { type: String, format: 'email' }),
    Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() || (o.optional ? null : '') : value)),
    IsEmail({}, { message: 'Enter a valid email address.' }),
    MaxLength(254, { message: 'That email address is too long.' }),
  );

/** Passwords are checked but never trimmed or changed. */
export const Secret = (o: Base & { min?: number } = {}) =>
  applyDecorators(ApiProperty({ type: String, format: 'password' }), IsString({ message: 'This is required.' }), MinLength(o.min ?? 1, { message: o.min ? `Use at least ${o.min} characters.` : 'This is required.' }), MaxLength(200));

export const Id = (o: Base = {}) =>
  applyDecorators(...presence(o, { type: String, format: 'uuid' }), tidy(o.optional), IsUUID(undefined, { message: o.optional ? 'Choose an option from the list.' : 'Choose one.' }));

export const Ids = (o: Base & { max?: number } = {}) =>
  applyDecorators(...presence(o, { type: [String], format: 'uuid' }), IsArray(), ArrayMaxSize(o.max ?? 200), IsUUID(undefined, { each: true, message: 'Choose options from the list.' }));

export const Flag = (o: Base = {}) =>
  applyDecorators(
    ...presence(o, { type: Boolean }),
    Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value)),
    IsBoolean({ message: 'Choose yes or no.' }),
  );

export const Choice = <T extends Record<string, string>>(values: T, o: Base = {}) =>
  applyDecorators(...presence(o, { enum: Object.values(values) }), tidy(o.optional), IsEnum(values, { message: 'Choose an option from the list.' }));

export const Whole = (o: Base & { min?: number; max?: number } = {}) =>
  applyDecorators(
    ...presence(o, { type: Number }),
    Type(() => Number),
    IsInt({ message: 'Enter a whole number.' }),
    Min(o.min ?? 0, { message: `Must be ${o.min ?? 0} or more.` }),
    Max(o.max ?? 2_000_000_000, { message: `Must be ${o.max ?? 2_000_000_000} or less.` }),
  );

/** A part of a whole, such as 0.25. */
export const Decimal = (o: Base & { min: number; max: number }) =>
  applyDecorators(
    ...presence(o, { type: Number, example: 0.5 }),
    Type(() => Number),
    IsNumber({ allowNaN: false, allowInfinity: false }, { message: 'Enter a number.' }),
    Min(o.min, { message: `Must be ${o.min} or more.` }),
    Max(o.max, { message: `Must be ${o.max} or less.` }),
  );

export const Money = (o: Base & { min?: number } = {}) =>
  applyDecorators(
    ...presence(o, { type: Number, example: 25000 }),
    Type(() => Number),
    IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: 'Enter an amount, with no more than 2 decimal places.' }),
    Min(o.min ?? 0, { message: `Must be ${o.min ?? 0} or more.` }),
    Max(999_999_999_999, { message: 'That amount is too large.' }),
  );

/** Calendar date, YYYY-MM-DD. */
export const Day = (o: Base = {}) =>
  applyDecorators(...presence(o, { type: String, format: 'date' }), tidy(o.optional), Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Enter a date.' }), IsISO8601({ strict: true }, { message: 'Enter a real date.' }));

export const Moment = (o: Base = {}) =>
  applyDecorators(...presence(o, { type: String, format: 'date-time' }), tidy(o.optional), IsISO8601({ strict: true }, { message: 'Enter a date and time.' }));
