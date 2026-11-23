// Shared by client and server: no React, Hono, or database imports.

export type TunnelStatus = 'healthy' | 'degraded' | 'down' | 'inactive' | string

export type Tunnel = {
  tunnel_id: string
  account_id: string
  account_name: string
  name: string
  status: TunnelStatus
  /** remote: configured through the API (editable); local: a config file on the host (read-only here). */
  managed: 'remote' | 'local'
  version: number | null
  conns: number
  routes: number
}

/** One ingress rule. `extra` keeps the fields this app does not edit (originRequest, ...) so a save never drops them. */
export type Rule = { hostname: string; path: string; service: string; extra?: Record<string, unknown> }
export type CatchAll = { service: string; extra?: Record<string, unknown> }

export type TunnelConfig = {
  tunnel: Omit<Tunnel, 'routes' | 'version'>
  version: number | null
  ingress: Rule[]
  catchAll: CatchAll
  /** Active zones of the account: the only domains a hostname may use. */
  zones: { zone_id: string; name: string }[]
  autoDns: boolean
  canEdit: boolean
  /** Why the editor is read-only (a local tunnel, a token without the permission, rules the editor cannot show). */
  reason: string | null
  /** Whether the token may change DNS: without it, "Kelola DNS otomatis" is off and disabled. */
  canDns: boolean
}

export type HostnameRow = {
  hostname: string
  path: string
  service: string
  tunnel_id: string
  tunnel_name: string
  tunnel_status: TunnelStatus
  managed: 'remote' | 'local'
  account_id: string
  account_name: string
  /** False when the hostname's domain is not a zone of the account: its DNS is not managed here. */
  in_zone: boolean
}

export type SaveInput = { version: number | null; ingress: Rule[]; catchAll: CatchAll; manageDns: boolean }

export type DnsAction = {
  op: 'create' | 'repoint' | 'delete' | 'skip'
  hostname: string
  /** What is there now (for repoint, delete, skip), e.g. "A 203.0.113.10". */
  current: string | null
  note: string
}

export type Plan = {
  added: Rule[]
  changed: { before: Rule; after: Rule }[]
  removed: Rule[]
  catchAll: { before: string; after: string } | null
  orderChanged: boolean
  dns: DnsAction[]
}

export type SaveResult = { version: number | null; dns: (DnsAction & { done: boolean; error: string | null })[] }

export type CheckResult = { hostname: string; online: boolean; status: number | null; ms: number | null; colo: string | null; error: string | null }

const HOST = /^(\*\.)?(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/
const SERVICE = /^(https?:\/\/[^\s]+|tcp:\/\/[^\s]+|ssh:\/\/[^\s]+|rdp:\/\/[^\s]+|smb:\/\/[^\s]+|unix:[^\s]+|unix\+tls:[^\s]+|http_status:[1-5]\d\d|hello_world|bastion)$/
const MAX_RULES = 200

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Validates the editor's rules. Returns an Indonesian error message, or the clean input. */
export function parseSave(value: unknown): SaveInput | string {
  if (!plain(value)) return 'Data tidak valid.'
  const { version, ingress, catchAll, manageDns } = value
  if (version !== null && (typeof version !== 'number' || !Number.isInteger(version))) return 'Versi konfigurasi tidak valid.'
  if (!Array.isArray(ingress) || ingress.length > MAX_RULES) return `Kirim 0–${MAX_RULES} route.`
  const rules: Rule[] = []
  for (const [i, r] of ingress.entries()) {
    if (!plain(r)) return `Route ${i + 1} tidak valid.`
    const hostname = typeof r.hostname === 'string' ? r.hostname.trim().toLowerCase() : ''
    const path = typeof r.path === 'string' ? r.path.trim() : ''
    const service = typeof r.service === 'string' ? r.service.trim() : ''
    if (!HOST.test(hostname)) return `Hostname route ${i + 1} tidak valid: ${hostname || '(kosong)'}.`
    if (path.length > 200) return `Path route ${i + 1} terlalu panjang.`
    if (!SERVICE.test(service)) return `Service route ${i + 1} tidak valid: ${service || '(kosong)'}. Contoh: http://localhost:8080, ssh://localhost:22, http_status:404.`
    if (r.extra !== undefined && !plain(r.extra)) return `Route ${i + 1} tidak valid.`
    rules.push({ hostname, path, service, ...(r.extra ? { extra: r.extra } : {}) })
  }
  const seen = new Set<string>()
  for (const r of rules) {
    const key = `${r.hostname}|${r.path}`
    if (seen.has(key)) return `${r.hostname}${r.path} muncul dua kali.`
    seen.add(key)
  }
  if (!plain(catchAll) || typeof catchAll.service !== 'string' || !SERVICE.test(catchAll.service.trim())) return 'Service catch-all tidak valid. Contoh: http_status:404.'
  if (catchAll.extra !== undefined && !plain(catchAll.extra)) return 'Catch-all tidak valid.'
  return { version: version as number | null, ingress: rules, catchAll: { service: catchAll.service.trim(), ...(catchAll.extra ? { extra: catchAll.extra as Record<string, unknown> } : {}) }, manageDns: manageDns === true }
}

/** The zone a hostname belongs to: the longest zone name that is the hostname or a suffix of it ("*." ignored). */
export function zoneFor<Z extends { name: string }>(zones: Z[], hostname: string): Z | null {
  const host = hostname.replace(/^\*\./, '')
  let best: Z | null = null
  for (const z of zones) if ((host === z.name || host.endsWith(`.${z.name}`)) && (!best || z.name.length > best.name.length)) best = z
  return best
}

export const tunnelTarget = (tunnelId: string) => `${tunnelId}.cfargotunnel.com`

/** "app.contoh.id/admin/* → http://localhost:4000", for the log and the preview. */
export const ruleText = (r: Rule) => `${r.hostname}${r.path} → ${r.service}`

/** The route part of a plan: rules compared by hostname and path. */
export function diffRules(before: Rule[], beforeCatchAll: string, after: Rule[], afterCatchAll: string): Omit<Plan, 'dns'> {
  const key = (r: Rule) => `${r.hostname}|${r.path}`
  const old = new Map(before.map((r) => [key(r), r])), now = new Map(after.map((r) => [key(r), r]))
  const kept = after.filter((r) => old.has(key(r))).map(key)
  return {
    added: after.filter((r) => !old.has(key(r))),
    removed: before.filter((r) => !now.has(key(r))),
    changed: after.filter((r) => old.has(key(r)) && old.get(key(r))!.service !== r.service).map((r) => ({ before: old.get(key(r))!, after: r })),
    catchAll: beforeCatchAll !== afterCatchAll ? { before: beforeCatchAll, after: afterCatchAll } : null,
    orderChanged: kept.join() !== before.filter((r) => now.has(key(r))).map(key).join(),
  }
}

/** Hostnames to give a CNAME and hostnames whose CNAME may go, from the rules before and after. */
export function hostnameChanges(before: Rule[], after: Rule[]) {
  const old = new Set(before.map((r) => r.hostname)), now = new Set(after.map((r) => r.hostname))
  return { add: [...now].filter((h) => !old.has(h)), remove: [...old].filter((h) => !now.has(h)) }
}
