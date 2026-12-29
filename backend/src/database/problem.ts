/** Says in plain words why the database can't be used. Never includes the address, the user or the password. */
export function databaseProblem(e: unknown): string {
  const { code } = e as { code?: string };
  if (code === 'P2021' || code === 'P2022') return 'The database is missing some tables. Run `pnpm db:deploy` in the backend folder with this DATABASE_URL.';
  if (code === 'P1003') return 'The database named in DATABASE_URL does not exist.';
  if (code === 'P1000') return 'The database refused the name or password in DATABASE_URL.';
  return 'The database is not reachable.';
}
