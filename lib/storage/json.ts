/** JSON as Postgres jsonb accepts it: NUL and unpaired surrogates (common in truncated web text) are dropped, NaN becomes null. */
export function toJsonb<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'string' ? v.replace(/\0|\p{Cs}/gu, '') : v)));
}
