export const MAX_ATTEMPTS = 8;
const BASE_MS = 15_000;
const CAP_MS = 15 * 60_000;

/** Delay after the nth attempt (1-based): 15s, 30s, 60s ... capped at 15 minutes. */
export const backoffMs = (attempt: number) => Math.min(CAP_MS, BASE_MS * 2 ** Math.max(0, attempt - 1));

/** For failures no retry can fix. */
export class TerminalJobError extends Error {
  constructor(message: string) { super(message); this.name = 'TerminalJobError'; }
}

const RETRYABLE_4XX = new Set([408, 425, 429]);
/** Data errors, constraint violations, missing privileges or schema: the same call fails the same way again. */
const TERMINAL_SQL = /^(22|23|42)/;

/** Bugs and rejected data are terminal; network, capacity and unknown failures are worth another try. */
export function isTerminal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code, status, cause } = error as { name?: unknown; code?: unknown; status?: unknown; cause?: unknown };
  if (name === 'TerminalJobError' || name === 'ZodError' || name === '$ZodError') return true;
  // fetch reports connection failures as a TypeError that carries a cause (or, in some runtimes, only a message).
  if (name === 'TypeError') return !cause && !/fetch|network/i.test(String((error as Error).message));
  if (name === 'RangeError' || name === 'ReferenceError' || name === 'SyntaxError') return true;
  if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return TERMINAL_SQL.test(code);
  return typeof status === 'number' && status >= 400 && status < 500 && !RETRYABLE_4XX.has(status);
}

export const errorText = (error: unknown): string =>
  (error instanceof Error ? `${error.name}: ${error.message}` : String((error as { message?: unknown })?.message ?? error)).slice(0, 1000);
