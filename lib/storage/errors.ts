/** A failed database call. `code` is the Postgres or PostgREST code, `status` the HTTP status (0 when unreachable). */
export class StoreError extends Error {
  constructor(message: string, readonly code: string | null, readonly status: number) {
    super(message);
    this.name = 'StoreError';
  }
}

export function unwrap<T>(res: { data: T; error: { message: string; code?: string } | null; status: number }, action: string): T {
  if (res.error) throw new StoreError(`Could not ${action}: ${res.error.message}`, res.error.code || null, res.status);
  return res.data;
}
