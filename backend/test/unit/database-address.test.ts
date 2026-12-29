import { expect, it } from 'vitest';
import { directAddress } from '../../src/config/env';

it('uses the direct address when given Neon’s pooled one, and leaves every other address alone', () => {
  expect(directAddress(' postgresql://u:p-pooler.x@ep-cool-123-pooler.eu-central-1.aws.neon.tech/db?sslmode=require ')).toBe('postgresql://u:p-pooler.x@ep-cool-123.eu-central-1.aws.neon.tech/db?sslmode=require');
  for (const same of ['postgresql://u:p@ep-cool-123.eu-central-1.aws.neon.tech/db', 'postgresql://u:p@db-pooler.example.com/db', 'postgresql://u:p@127.0.0.1:5442/db']) expect(directAddress(same)).toBe(same);
});
