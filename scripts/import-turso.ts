/// <reference types="bun" />
/**
 * Converts legacy Turso (libSQL) data into the import payload for InfaqlinkDb.
 *
 *   bun run scripts/import-turso.ts [--source data/infaq-dakwah.db] [--out data/import.json] [--verify]
 *
 * The source is a local SQLite dump of the Turso database. The output JSON ({links, transactions, events})
 * is ingested in batches by the admin import endpoint.
 */
import { Database } from 'bun:sqlite';
import { convert, summarize, type ImportPayload, type ImportReport, type LegacyLink, type LegacyTransaction } from './import-convert';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const source = arg('--source', 'data/infaq-dakwah.db');
const out = arg('--out', 'data/import.json');
const verify = process.argv.includes('--verify');

// WAL-mode dumps cannot be opened read-only without their -shm file; nothing below writes.
const db = new Database(source);
const legacyLinks = db.query('SELECT id, title, link, createdAt, updatedAt FROM links').all() as LegacyLink[];
const legacyTx = db.query('SELECT * FROM transactions ORDER BY datetime ASC, id ASC').all() as LegacyTransaction[];

const { report, ...payload } = convert(legacyLinks, legacyTx, Date.now());
await Bun.write(out, JSON.stringify(payload));

const rp = (n: number) => 'Rp' + n.toLocaleString('id-ID');
function print(r: ImportReport) {
  console.log(`Sumber: ${source}`);
  console.log(`Output: ${out}`);
  console.log(`Link: ${r.links}`);
  console.log(`Transaksi: ${r.transactions} (dilewati: ${r.skipped.length})`);
  console.log('Per status:', r.byStatus);
  console.log('Per metode:', r.byFlow);
  console.log('Per status/metode:', r.byStatusFlow);
  console.log(`Berhasil tanpa voucher: ${r.paidCountExclVoucher} transaksi, ${rp(r.paidSumExclVoucher)}`);
  console.log(`Terhubung ke link: ${r.matchedToLink}/${r.transactions}`);
  if (r.unmatchedTargets.length) {
    console.log('URL tujuan tanpa link (10 teratas):');
    for (const u of r.unmatchedTargets) console.log(`  ${String(u.count).padStart(4)}  ${u.url}`);
  }
  for (const s of r.skipped) console.log(`  dilewati ${s.id}: ${s.reason}`);
}
print(report);

if (verify) {
  const src = db
    .query(
      `SELECT status, count(*) AS n, sum(CASE WHEN flow != 'voucher' THEN amount ELSE 0 END) AS s
       FROM transactions GROUP BY status`
    )
    .all() as { status: string; n: number; s: number }[];
  const written = JSON.parse(await Bun.file(out).text()) as ImportPayload;
  const got = summarize(written.links.length, written.transactions);
  const sums: Record<string, number> = {};
  for (const t of written.transactions) if (t.flow !== 'voucher') sums[t.status] = (sums[t.status] ?? 0) + t.amount;
  let ok = written.links.length === legacyLinks.length && written.events.length === written.transactions.length;
  for (const row of src) {
    const n = got.byStatus[row.status] ?? 0;
    const s = sums[row.status] ?? 0;
    const match = n === row.n && s === (row.s ?? 0);
    if (!match) ok = false;
    console.log(`verifikasi ${row.status}: sumber ${row.n} / ${rp(row.s ?? 0)}, output ${n} / ${rp(s)} ${match ? 'OK' : 'BEDA'}`);
  }
  console.log(ok ? 'Verifikasi: cocok' : 'Verifikasi: TIDAK cocok');
  if (!ok) process.exit(1);
}
