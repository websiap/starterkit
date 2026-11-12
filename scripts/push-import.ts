/**
 * Sends `data/import.json` (from import-turso.ts) to a running deployment, in batches, as an admin.
 *
 *   ADMIN_USERNAME=... ADMIN_PASSWORD=... bun run scripts/push-import.ts https://infaq.dakwah.id [data/import.json]
 *
 * Safe to re-run: links and transactions are replaced by id, and events already recorded are skipped.
 */
import { readFileSync } from 'node:fs';

const [target, file = 'data/import.json'] = process.argv.slice(2);
const username = process.env.ADMIN_USERNAME;
const password = process.env.ADMIN_PASSWORD;
if (!target || !username || !password) {
  console.error('Pakai: ADMIN_USERNAME=... ADMIN_PASSWORD=... bun run scripts/push-import.ts <origin> [file]');
  process.exit(1);
}
const parsed = new URL(target);
if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
  throw new Error('Gunakan origin HTTP(S) tanpa path, query, fragment, atau kredensial.');
}
const origin = parsed.origin;

const headers = { 'content-type': 'application/json', origin };
const login = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers, body: JSON.stringify({ username, password }) });
if (!login.ok) {
  console.error('Login gagal:', await login.text());
  process.exit(1);
}
const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
if (!cookie) throw new Error('Login tidak mengembalikan sesi.');
const account = await login.json() as { user?: { role: string; must_change_password: boolean } };
if (account.user?.role !== 'admin' || account.user.must_change_password) {
  throw new Error('Impor memerlukan admin dengan kata sandi permanen. Ganti kata sandi lewat aplikasi dahulu.');
}

const data = JSON.parse(readFileSync(file, 'utf8')) as Record<'links' | 'transactions' | 'events', unknown[]>;
if (!data || typeof data !== 'object' || ['links', 'transactions', 'events'].some((key) => !Array.isArray(data[key as keyof typeof data]))) {
  throw new Error('Payload impor harus berisi array links, transactions, dan events.');
}
const encoder = new TextEncoder();
for (const key of ['links', 'transactions', 'events'] as const) {
  let sent = 0;
  while (sent < data[key].length) {
    const rows: string[] = [];
    let bytes = encoder.encode(`{"${key}":[]}`).length;
    while (sent + rows.length < data[key].length && rows.length < 500) {
      const row = JSON.stringify(data[key][sent + rows.length]);
      const size = encoder.encode(row).length + (rows.length ? 1 : 0);
      if (bytes + size > 480 * 1024) {
        if (!rows.length) throw new Error(`${key} baris ${sent} terlalu besar untuk satu permintaan.`);
        break;
      }
      rows.push(row);
      bytes += size;
    }
    const res = await fetch(`${origin}/api/admin/import`, {
      method: 'POST', headers: { ...headers, cookie }, body: `{"${key}":[${rows.join(',')}]}`,
    });
    if (!res.ok) {
      console.error(`Gagal mengirim ${key} (baris ${sent}–${sent + rows.length}):`, res.status, await res.text());
      process.exit(1);
    }
    sent += rows.length;
  }
  console.log(`${key}: ${sent} terkirim`);
}
