// Cloudflare's tunnel objects and how they map to this app's rules. Pure: no database, no network.
import type { CatchAll, Rule } from './contract'
import type { TunnelRow } from './server'

export type CfTunnel = { id: string; name: string; status?: string; connections?: unknown[]; remote_config?: boolean; config_src?: string; deleted_at?: string | null }
export type CfIngress = { hostname?: string; path?: string; service?: string; [key: string]: unknown }
export type CfConfig = { tunnel_id?: string; version?: number; config?: { ingress?: CfIngress[]; [key: string]: unknown } | null; source?: string }

export const tunnelRow = (t: CfTunnel): TunnelRow => ({
  tunnel_id: t.id, name: t.name, status: t.status ?? 'inactive',
  managed: t.remote_config || t.config_src === 'cloudflare' ? 'remote' : 'local',
  conns: t.connections?.length ?? 0,
})

/**
 * The rules and the catch-all of a configuration. `unsupported` is set when a rule other than the last has no hostname:
 * the editor cannot show it, so the tunnel stays read-only rather than lose it on save.
 */
export function splitIngress(ingress: CfIngress[] | undefined): { rules: Rule[]; catchAll: CatchAll; unsupported: boolean } {
  const list = ingress ?? []
  const last = list.at(-1)
  const hasCatchAll = !!last && !last.hostname
  const body = hasCatchAll ? list.slice(0, -1) : list
  const rules = body.filter((r) => r.hostname).map(({ hostname, path, service, ...extra }) => ({
    hostname: String(hostname).toLowerCase(), path: path ?? '', service: service ?? '', ...(Object.keys(extra).length ? { extra } : {}),
  }))
  const { service = 'http_status:404', hostname: _h, path: _p, ...extra } = hasCatchAll ? last! : {}
  return { rules, catchAll: { service, ...(Object.keys(extra).length ? { extra } : {}) }, unsupported: body.some((r) => !r.hostname) }
}

/** The ingress array to send: the rules, then the catch-all (Cloudflare refuses a configuration without one). */
export const joinIngress = (rules: Rule[], catchAll: CatchAll): CfIngress[] => [
  ...rules.map((r) => ({ hostname: r.hostname, ...(r.path ? { path: r.path } : {}), service: r.service, ...r.extra })),
  { service: catchAll.service, ...catchAll.extra },
]
