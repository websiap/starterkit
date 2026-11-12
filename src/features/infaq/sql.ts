/** The slice of DO `SqlStorage` the domain modules use, so they can also run on bun:sqlite in tests. */
export interface Sql {
  exec<T extends object = Record<string, unknown>>(
    query: string,
    ...bindings: unknown[]
  ): { toArray(): T[]; one(): T; readonly rowsWritten: number };
}

export const now = () => Date.now();

/** Rule violations whose message is safe to show the user. */
export class UserError extends Error {}

export function first<T>(rows: T[]): T | undefined {
  return rows[0];
}

/** `?, ?, ?` for an IN list. */
export const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/** `YYYY-MM-DD HH:mm:ss` in Asia/Jakarta, the format the old API returned and the gate still reads. */
export function wibString(ms: number): string {
  return new Date(ms + WIB_OFFSET_MS).toISOString().slice(0, 19).replace('T', ' ');
}

/** `YYYY-MM-DD` in Asia/Jakarta. */
export function wibDay(ms: number): string {
  return wibString(ms).slice(0, 10);
}

/** Parses `YYYY-MM-DD HH:mm:ss` (Asia/Jakarta) to epoch ms. */
export function parseWib(s: string): number {
  const t = Date.parse(s.trim().replace(' ', 'T') + '+07:00');
  if (Number.isNaN(t)) throw new Error(`Waktu tidak valid: ${s}`);
  return t;
}

/** Epoch ms of 00:00 Asia/Jakarta for a `YYYY-MM-DD` day. */
export function wibDayStart(day: string): number {
  return parseWib(`${day} 00:00:00`);
}

/** A whole number within [min, max], or the fallback. Guards LIMIT/OFFSET binds: NaN fails in DO SQLite. */
export function clampInt(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), min), max) : fallback;
}
