/** The next number of `scope` in `period`. Call it in the write that uses the number. */
export const nextNumber = (sql: SqlStorage, scope: 'payment' | 'letter', period: string) =>
  sql.exec<{ last: number }>('INSERT INTO bukuwarga_counters (scope, period, last) VALUES (?, ?, 1) ON CONFLICT(scope, period) DO UPDATE SET last = last + 1 RETURNING last', scope, period).one().last

/** A random 22-character token for a link (128 bits, base64url). */
export const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
