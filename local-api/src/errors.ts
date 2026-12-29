/** Something the person can act on. The message is shown to them as it is. */
export class UserError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = 'refused',
  ) {
    super(message);
  }
}
