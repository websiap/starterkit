// SQL of the DNS plugin: the record snapshot (for cross-account search) and the Worker custom domains (for badges).
// Runs only inside the Durable Object; every function is synchronous.
import type { Perm } from '@/features/cf/contract'
import type { DnsZone, RecordHit } from './contract'

export const MIGRATION = `CREATE TABLE cfdns_records (
    record_id TEXT PRIMARY KEY,
    zone_id TEXT NOT NULL REFERENCES cf_zones(zone_id) ON DELETE CASCADE,
    account_id TEXT NOT NULL,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    content TEXT NOT NULL,
    proxied INTEGER NOT NULL DEFAULT 0,
    ttl INTEGER NOT NULL DEFAULT 1,
    priority INTEGER
  );
  CREATE INDEX cfdns_records_zone ON cfdns_records(zone_id, type, name);
  CREATE TABLE cfdns_worker_domains (
    hostname TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES cf_accounts(account_id) ON DELETE CASCADE,
    service TEXT NOT NULL
  );`

/** A record as Cloudflare lists it (the fields used here). */
export type CfRecord = { id: string; type: string; name: string; content: string; proxied?: boolean; proxiable?: boolean; ttl: number; priority?: number; data?: Record<string, string | number> }

export type Row = { record_id: string; zone_id: string; account_id: string; type: string; name: string; content: string; proxied: number; ttl: number; priority: number | null }

const insert = (sql: SqlStorage, zoneId: string, accountId: string, r: CfRecord) => sql.exec(
  `INSERT INTO cfdns_records (record_id, zone_id, account_id, type, name, content, proxied, ttl, priority) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(record_id) DO UPDATE SET type = excluded.type, name = excluded.name, content = excluded.content, proxied = excluded.proxied, ttl = excluded.ttl, priority = excluded.priority`,
  r.id, zoneId, accountId, r.type, r.name, r.content, r.proxied ? 1 : 0, r.ttl, r.priority ?? null)

const zoneExists = (sql: SqlStorage, zoneId: string) => sql.exec('SELECT 1 FROM cf_zones WHERE zone_id = ?', zoneId).toArray().length > 0

/** Replaces one zone's records in the snapshot (a sync step). Skipped when the zone left the snapshot meanwhile. */
export function replaceZoneRecords(sql: SqlStorage, zoneId: string, accountId: string, records: CfRecord[]) {
  if (!zoneExists(sql, zoneId)) return
  sql.exec('DELETE FROM cfdns_records WHERE zone_id = ?', zoneId)
  for (const r of records) insert(sql, zoneId, accountId, r)
}

/** Records one changed record after a write from the app. */
export function upsertRecord(sql: SqlStorage, zoneId: string, accountId: string, record: CfRecord) {
  if (zoneExists(sql, zoneId)) insert(sql, zoneId, accountId, record)
}

export function removeRecord(sql: SqlStorage, recordId: string) {
  sql.exec('DELETE FROM cfdns_records WHERE record_id = ?', recordId)
}

export function replaceWorkerDomains(sql: SqlStorage, accountId: string, domains: { hostname: string; service: string }[]) {
  sql.exec('DELETE FROM cfdns_worker_domains WHERE account_id = ?', accountId)
  for (const d of domains) sql.exec('INSERT OR REPLACE INTO cfdns_worker_domains (hostname, account_id, service) VALUES (?, ?, ?)', d.hostname.toLowerCase(), accountId, d.service)
}

export function workerDomains(sql: SqlStorage, accountId: string): Map<string, string> {
  return new Map(sql.exec<{ hostname: string; service: string }>('SELECT hostname, service FROM cfdns_worker_domains WHERE account_id = ?', accountId).toArray().map((d) => [d.hostname, d.service]))
}

export const recordCount = (sql: SqlStorage, zoneId: string) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM cfdns_records WHERE zone_id = ?', zoneId).one().n

const canEdit = (perms: string) => (JSON.parse(perms) as Perm[]).includes('dns')

/** Every zone of every account, with its record count in the snapshot. */
export function zones(sql: SqlStorage): DnsZone[] {
  return sql.exec<Omit<DnsZone, 'canEdit'> & { perms: string; token_status: string }>(
    `SELECT z.zone_id, z.name, z.status, z.plan, z.account_id, a.name AS account_name, a.perms, t.status AS token_status,
       (SELECT count(*) FROM cfdns_records r WHERE r.zone_id = z.zone_id) AS records
     FROM cf_zones z JOIN cf_accounts a ON a.account_id = z.account_id JOIN cf_tokens t ON t.id = a.token_id
     ORDER BY a.name COLLATE NOCASE, z.name`).toArray()
    .map(({ perms, token_status, ...z }) => ({ ...z, canEdit: token_status === 'ok' && canEdit(perms) }))
}

/** One zone of one account: the guard for every live call. Null when the zone is not that account's. */
export function zoneOf(sql: SqlStorage, accountId: string, zoneId: string) {
  return sql.exec<{ zone_id: string; name: string; account_id: string; account_name: string; perms: string }>(
    `SELECT z.zone_id, z.name, z.account_id, a.name AS account_name, a.perms FROM cf_zones z JOIN cf_accounts a ON a.account_id = z.account_id
     WHERE z.zone_id = ? AND z.account_id = ?`, zoneId, accountId).toArray()[0] ?? null
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`

/** Records in the snapshot whose name or content contains `q`, across every account. */
export function search(sql: SqlStorage, q: string, limit = 100): RecordHit[] {
  const pattern = like(q.toLowerCase())
  return sql.exec<RecordHit>(
    `SELECT r.record_id, r.zone_id, z.name AS zone_name, r.account_id, a.name AS account_name, r.type, r.name, r.content
     FROM cfdns_records r JOIN cf_zones z ON z.zone_id = r.zone_id JOIN cf_accounts a ON a.account_id = r.account_id
     WHERE lower(r.name) LIKE ? ESCAPE '\\' OR lower(r.content) LIKE ? ESCAPE '\\'
     ORDER BY r.name, r.type LIMIT ?`, pattern, pattern, limit).toArray()
}
