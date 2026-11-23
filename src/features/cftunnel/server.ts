// SQL of the Tunnel plugin: the snapshot of tunnels and their ingress hostnames. Runs only inside the Durable Object;
// every function is synchronous.
import type { Perm } from '@/features/cf/contract'
import { zoneFor, type HostnameRow, type Rule, type Tunnel } from './contract'

export const MIGRATION = `CREATE TABLE cftunnel_tunnels (
    tunnel_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES cf_accounts(account_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    status TEXT NOT NULL,
    managed TEXT NOT NULL CHECK(managed IN ('remote', 'local')),
    version INTEGER,
    conns INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX cftunnel_tunnels_account ON cftunnel_tunnels(account_id, name);
  CREATE TABLE cftunnel_routes (
    tunnel_id TEXT NOT NULL REFERENCES cftunnel_tunnels(tunnel_id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    hostname TEXT NOT NULL,
    path TEXT NOT NULL DEFAULT '',
    service TEXT NOT NULL,
    PRIMARY KEY (tunnel_id, position)
  );
  CREATE INDEX cftunnel_routes_host ON cftunnel_routes(hostname);`

export type TunnelRow = { tunnel_id: string; name: string; status: string; managed: 'remote' | 'local'; conns: number }

/** Makes an account's tunnels match the list (a sync step). Rows are updated in place so their routes stay. */
export function replaceTunnels(sql: SqlStorage, accountId: string, list: TunnelRow[]) {
  if (!sql.exec('SELECT 1 FROM cf_accounts WHERE account_id = ?', accountId).toArray().length) return
  const keep = new Set(list.map((t) => t.tunnel_id))
  for (const { tunnel_id } of sql.exec<{ tunnel_id: string }>('SELECT tunnel_id FROM cftunnel_tunnels WHERE account_id = ?', accountId).toArray()) {
    if (!keep.has(tunnel_id)) sql.exec('DELETE FROM cftunnel_tunnels WHERE tunnel_id = ?', tunnel_id)
  }
  for (const t of list) sql.exec(`INSERT INTO cftunnel_tunnels (tunnel_id, account_id, name, status, managed, conns) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(tunnel_id) DO UPDATE SET name = excluded.name, status = excluded.status, managed = excluded.managed, conns = excluded.conns`,
  t.tunnel_id, accountId, t.name, t.status, t.managed, t.conns)
}

/** Replaces a tunnel's routes and version (a sync step, or after a save). Skipped when the tunnel left the snapshot. */
export function replaceRoutes(sql: SqlStorage, tunnelId: string, version: number | null, rules: Rule[]) {
  if (!sql.exec('SELECT 1 FROM cftunnel_tunnels WHERE tunnel_id = ?', tunnelId).toArray().length) return
  sql.exec('UPDATE cftunnel_tunnels SET version = ? WHERE tunnel_id = ?', version, tunnelId)
  sql.exec('DELETE FROM cftunnel_routes WHERE tunnel_id = ?', tunnelId)
  rules.forEach((r, i) => sql.exec('INSERT INTO cftunnel_routes (tunnel_id, position, hostname, path, service) VALUES (?, ?, ?, ?, ?)', tunnelId, i, r.hostname, r.path, r.service))
}

export const accountTunnels = (sql: SqlStorage, accountId: string) =>
  sql.exec<{ tunnel_id: string }>('SELECT tunnel_id FROM cftunnel_tunnels WHERE account_id = ? ORDER BY name', accountId).toArray().map((t) => t.tunnel_id)

/** Every tunnel of every account. */
export function tunnels(sql: SqlStorage): Tunnel[] {
  return sql.exec<Tunnel>(`SELECT t.tunnel_id, t.account_id, a.name AS account_name, t.name, t.status, t.managed, t.version, t.conns,
      (SELECT count(*) FROM cftunnel_routes r WHERE r.tunnel_id = t.tunnel_id) AS routes
    FROM cftunnel_tunnels t JOIN cf_accounts a ON a.account_id = t.account_id ORDER BY a.name COLLATE NOCASE, t.name`).toArray()
}

/** One tunnel of one account, with the account's permissions: the guard for every live call. */
export function tunnelOf(sql: SqlStorage, accountId: string, tunnelId: string) {
  const row = sql.exec<{ tunnel_id: string; name: string; account_id: string; account_name: string; perms: string }>(
    `SELECT t.tunnel_id, t.name, t.account_id, a.name AS account_name, a.perms FROM cftunnel_tunnels t JOIN cf_accounts a ON a.account_id = t.account_id
     WHERE t.tunnel_id = ? AND t.account_id = ?`, tunnelId, accountId).toArray()[0]
  return row ? { ...row, perms: JSON.parse(row.perms) as Perm[] } : null
}

/** The account's active zones, the only domains a hostname may use. */
export const activeZones = (sql: SqlStorage, accountId: string) =>
  sql.exec<{ zone_id: string; name: string }>(`SELECT zone_id, name FROM cf_zones WHERE account_id = ? AND status = 'active' ORDER BY name`, accountId).toArray()

/** Every ingress hostname of every tunnel, with whether its domain is a zone of the account. */
export function hostnames(sql: SqlStorage): HostnameRow[] {
  const zones = new Map<string, { name: string }[]>()
  return sql.exec<Omit<HostnameRow, 'in_zone'>>(`SELECT r.hostname, r.path, r.service, t.tunnel_id, t.name AS tunnel_name, t.status AS tunnel_status, t.managed,
      t.account_id, a.name AS account_name
    FROM cftunnel_routes r JOIN cftunnel_tunnels t ON t.tunnel_id = r.tunnel_id JOIN cf_accounts a ON a.account_id = t.account_id
    ORDER BY r.hostname, r.path`).toArray().map((h) => {
    if (!zones.has(h.account_id)) zones.set(h.account_id, sql.exec<{ name: string }>('SELECT name FROM cf_zones WHERE account_id = ?', h.account_id).toArray())
    return { ...h, in_zone: !!zoneFor(zones.get(h.account_id)!, h.hostname) }
  })
}

/** Which of `list` are ingress hostnames in the snapshot: the status check probes only those. */
export function knownHosts(sql: SqlStorage, list: string[]): string[] {
  const known = new Set(sql.exec<{ hostname: string }>('SELECT DISTINCT hostname FROM cftunnel_routes').toArray().map((r) => r.hostname))
  return list.filter((h) => known.has(h))
}
