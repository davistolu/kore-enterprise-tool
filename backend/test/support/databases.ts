/** Each Vitest worker gets its own copy of the test database, so files can run side by side. */
export const WORKERS = 4;

export function databaseUrl(worker?: number): string {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('Set TEST_DATABASE_URL to run the API tests.');
  const url = new URL(base);
  if (!url.pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must point at a database whose name ends in _test.');
  if (worker !== undefined) url.pathname += `_${worker}`;
  return url.toString();
}
