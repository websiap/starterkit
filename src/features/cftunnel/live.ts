// Live tunnel calls (docs/cf-manager/SPEC.md "Tunnel"): the editor reads the configuration from Cloudflare, a save
// re-reads it and refuses when its version moved, writes the whole ingress, then reconciles DNS. Runs inside the
// Durable Object.
import type { RpcContext } from '@/server/plugin'
import { getSetting } from '@/features/settings/server'
import { CfError, cfFetch } from '@/features/cf/api'
import { openToken } from '@/features/cf/crypto'
import { logActivity, sealedFor } from '@/features/cf/server'
import { describe } from '@/features/cfdns/contract'
import { removeRecord, upsertRecord, type CfRecord } from '@/features/cfdns/server'
import { joinIngress, splitIngress, tunnelRow, type CfConfig, type CfTunnel } from './cloudflare'
import {
  diffRules, hostnameChanges, ruleText, tunnelTarget, zoneFor,
  type DnsAction, type Plan, type Rule, type SaveInput, type SaveResult, type TunnelConfig,
} from './contract'
import { activeZones, replaceRoutes, tunnelOf } from './server'

export type Failure = { ok: false; status: 403 | 404 | 409 | 422 | 502; error: string }
const fail = (status: Failure['status'], error: string): Failure => ({ ok: false, status, error })

/** At most this many hostnames may gain or lose a CNAME in one save: each takes up to four Cloudflare calls. */
export const MAX_DNS_CHANGES = 10

type Zone = { zone_id: string; name: string }
type Ready = { ok: true; tunnel: NonNullable<ReturnType<typeof tunnelOf>>; token: string; zones: Zone[] }

async function prepare(ctx: RpcContext, accountId: string, tunnelId: string): Promise<Ready | Failure> {
  const tunnel = tunnelOf(ctx.sql, accountId, tunnelId)
  const sealed = tunnel ? sealedFor(ctx.sql, accountId) : null
  if (!tunnel || !sealed) return fail(404, 'Tunnel tidak ditemukan di akun ini.')
  if (sealed.status !== 'ok') return fail(403, 'Cloudflare menolak token akun ini. Ganti tokennya di halaman Akun & token.')
  if (!tunnel.perms.includes('tunnel')) return fail(403, 'Token kurang izin: Cloudflare Tunnel.')
  return { ok: true, tunnel, token: await openToken(ctx.env, sealed), zones: activeZones(ctx.sql, accountId) }
}

const failed = (error: unknown): Failure => {
  if (error instanceof CfError) return fail(error.status === 404 ? 404 : error.status === 400 || error.denied ? 422 : 502, error.status === 400 && error.detail ? `Cloudflare: ${error.detail}` : error.message)
  throw error
}

const base = (r: Ready) => `/accounts/${r.tunnel.account_id}/cfd_tunnel/${r.tunnel.tunnel_id}`

async function readLive(r: Ready) {
  const [tunnel, config] = await Promise.all([
    cfFetch<CfTunnel>(r.token, base(r)),
    cfFetch<CfConfig>(r.token, `${base(r)}/configurations`).catch((error) => { if (error instanceof CfError && error.status === 404) return null; throw error }),
  ])
  return { tunnel: tunnelRow(tunnel), config, ...splitIngress(config?.config?.ingress) }
}

/** The editor's data: the configuration as Cloudflare has it now. A read: it writes nothing. */
export async function getConfig(ctx: RpcContext, accountId: string, tunnelId: string): Promise<({ ok: true } & TunnelConfig) | Failure> {
  const ready = await prepare(ctx, accountId, tunnelId)
  if (!ready.ok) return ready
  try {
    const live = await readLive(ready)
    const reason = live.tunnel.managed === 'local' ? 'Tunnel ini dikelola lokal (file config di cloudflared). Ubah di server-nya, atau pindahkan ke konfigurasi remote di dashboard Cloudflare.'
      : live.unsupported ? 'Konfigurasi ini punya aturan tanpa hostname di tengah daftar; editor ini tidak bisa menampilkannya tanpa menghapusnya. Ubah di dashboard Cloudflare.'
      : null
    const canDns = ready.tunnel.perms.includes('dns')
    return {
      ok: true,
      tunnel: { ...live.tunnel, account_id: accountId, account_name: ready.tunnel.account_name },
      version: live.config?.version ?? null, ingress: live.rules, catchAll: live.catchAll, zones: ready.zones,
      autoDns: canDns && getSetting(ctx.sql, 'cf.tunnelAutoDns'), canEdit: !reason, reason, canDns,
    }
  } catch (error) {
    return failed(error)
  }
}

type Live = Awaited<ReturnType<typeof readLive>>

/** Refusals shared by the preview and the save: a moved version, a read-only tunnel, hostnames outside the account. */
function check(ready: Ready, live: Live, input: SaveInput): Failure | null {
  if (live.tunnel.managed === 'local' || live.unsupported) return fail(409, 'Tunnel ini hanya bisa dibaca di aplikasi ini.')
  if ((live.config?.version ?? null) !== input.version) return fail(409, `Konfigurasi tunnel berubah di luar aplikasi (versi ${input.version ?? '–'} → ${live.config?.version ?? '–'}). Muat ulang dulu, lalu ulangi perubahan Anda.`)
  const outside = [...new Set(input.ingress.filter((r) => !zoneFor(ready.zones, r.hostname)).map((r) => r.hostname))]
  if (outside.length) return fail(422, `Hostname di luar domain aktif akun ini: ${outside.join(', ')}.`)
  if (input.manageDns && !ready.tunnel.perms.includes('dns')) return fail(403, 'Token kurang izin DNS. Matikan "Kelola DNS otomatis" atau ganti tokennya.')
  if (input.manageDns) {
    const { add, remove } = hostnameChanges(live.rules, input.ingress)
    if (add.length + remove.length > MAX_DNS_CHANGES) return fail(422, `Terlalu banyak hostname berubah sekaligus (${add.length + remove.length}); simpan paling banyak ${MAX_DNS_CHANGES} perubahan hostname per kali.`)
  }
  return null
}

type Found = { zone: Zone; records: CfRecord[] }
const ADDRESS = ['A', 'AAAA', 'CNAME']

/** The A, AAAA, and CNAME records of a hostname, read live. */
async function lookup(ready: Ready, hostname: string): Promise<Found | null> {
  const zone = zoneFor(ready.zones, hostname)
  if (!zone) return null
  const records = await cfFetch<CfRecord[]>(ready.token, `/zones/${zone.zone_id}/dns_records?name=${encodeURIComponent(hostname)}&per_page=50`)
  return { zone, records: (records ?? []).filter((r) => ADDRESS.includes(r.type) && r.name.toLowerCase() === hostname) }
}

const shown = (records: CfRecord[]) => records.map((r) => `${r.type} ${r.content}`).join(', ') || null

/**
 * The DNS actions of a save (SPEC "DNS otomatis"): a new hostname gets a proxied CNAME to the tunnel (records pointing
 * elsewhere are repointed); a removed hostname loses its CNAME only while it still points to this tunnel.
 */
async function planDns(ready: Ready, before: Rule[], after: Rule[]): Promise<(DnsAction & { found: Found | null })[]> {
  const target = tunnelTarget(ready.tunnel.tunnel_id)
  const { add, remove } = hostnameChanges(before, after)
  const adds = await Promise.all(add.map(async (hostname) => {
    const found = await lookup(ready, hostname)
    const records = found?.records ?? []
    if (records.length === 1 && records[0]!.type === 'CNAME' && records[0]!.content === target) return { op: 'skip' as const, hostname, current: shown(records), note: 'sudah mengarah ke tunnel ini', found }
    if (records.length) return { op: 'repoint' as const, hostname, current: shown(records), note: 'diarahkan ulang ke tunnel ini', found }
    return { op: 'create' as const, hostname, current: null, note: 'CNAME proxied ke tunnel ini', found }
  }))
  const removes = await Promise.all(remove.map(async (hostname) => {
    const found = await lookup(ready, hostname)
    const mine = found?.records.find((r) => r.type === 'CNAME' && r.content === target)
    if (mine) return { op: 'delete' as const, hostname, current: shown([mine]), note: 'CNAME tunnel ini dihapus', found }
    return { op: 'skip' as const, hostname, current: shown(found?.records ?? []), note: found?.records.length ? 'mengarah ke tempat lain, dibiarkan' : 'tidak ada record', found }
  }))
  return [...adds, ...removes]
}

/** What a save would change, without writing anything. A read. */
export async function preview(ctx: RpcContext, accountId: string, tunnelId: string, input: SaveInput): Promise<({ ok: true } & Plan) | Failure> {
  const ready = await prepare(ctx, accountId, tunnelId)
  if (!ready.ok) return ready
  try {
    const live = await readLive(ready)
    const refused = check(ready, live, input)
    if (refused) return refused
    const dns = input.manageDns ? (await planDns(ready, live.rules, input.ingress)).map(({ found: _f, ...a }) => a) : []
    return { ok: true, ...diffRules(live.rules, live.catchAll.service, input.ingress, input.catchAll.service), dns }
  } catch (error) {
    return failed(error)
  }
}

/**
 * Saves the ingress. The tunnel check and the token happen under the lock (taken even on an early refusal); Cloudflare
 * is called outside it; the snapshot (routes, and DNS records when cfdns keeps them) and the log are written in one
 * step at the end. A DNS action that fails does not undo the ingress: it is reported and logged as failed.
 */
export async function save(ctx: RpcContext, accountId: string, tunnelId: string, input: SaveInput): Promise<({ ok: true } & SaveResult) | Failure> {
  const ready = await ctx.write(() => prepare(ctx, accountId, tunnelId))
  if (!ready.ok) return ready
  try {
    const live = await readLive(ready)
    const refused = check(ready, live, input)
    if (refused) return refused
    const actions = input.manageDns ? await planDns(ready, live.rules, input.ingress) : []
    const saved = await cfFetch<CfConfig>(ready.token, `${base(ready)}/configurations`, {
      method: 'PUT', body: JSON.stringify({ config: { ...live.config?.config, ingress: joinIngress(input.ingress, input.catchAll) } }),
    })
    const target = tunnelTarget(tunnelId)
    const results: (SaveResult['dns'][number] & { zone: string | null; upserted: CfRecord[]; removed: string[] })[] = []
    for (const { found, ...action } of actions) {
      const result = { ...action, done: action.op === 'skip', error: null as string | null, zone: found?.zone.zone_id ?? null, upserted: [] as CfRecord[], removed: [] as string[] }
      try {
        const zone = found!.zone.zone_id, path = `/zones/${zone}/dns_records`
        const cname = { type: 'CNAME', name: action.hostname, content: target, proxied: true, ttl: 1 }
        if (action.op === 'create') result.upserted.push(await cfFetch<CfRecord>(ready.token, path, { method: 'POST', body: JSON.stringify(cname) }))
        if (action.op === 'repoint') {
          const existing = found!.records
          const keep = existing.find((r) => r.type === 'CNAME')
          for (const r of existing.filter((r) => r !== keep)) { await cfFetch(ready.token, `${path}/${r.id}`, { method: 'DELETE' }); result.removed.push(r.id) }
          result.upserted.push(keep
            ? await cfFetch<CfRecord>(ready.token, `${path}/${keep.id}`, { method: 'PATCH', body: JSON.stringify(cname) })
            : await cfFetch<CfRecord>(ready.token, path, { method: 'POST', body: JSON.stringify(cname) }))
        }
        if (action.op === 'delete') {
          const mine = found!.records.find((r) => r.type === 'CNAME' && r.content === target)!
          await cfFetch(ready.token, `${path}/${mine.id}`, { method: 'DELETE' })
          result.removed.push(mine.id)
        }
        if (action.op !== 'skip') result.done = true
      } catch (error) {
        if (!(error instanceof CfError)) throw error
        result.error = error.detail ? `${error.message} (${error.detail})` : error.message
      }
      results.push(result)
    }
    const version = saved?.version ?? null
    await ctx.write(() => {
      replaceRoutes(ctx.sql, tunnelId, version, input.ingress)
      logActivity(ctx.sql, {
        account_id: accountId, kind: 'tunnel', action: 'Simpan ingress', target: ready.tunnel.name,
        before: [...live.rules.map(ruleText), `(lainnya) → ${live.catchAll.service}`].join('\n') + `\nversi ${live.config?.version ?? '–'}`,
        after: [...input.ingress.map(ruleText), `(lainnya) → ${input.catchAll.service}`].join('\n') + `\nversi ${version ?? '–'}`,
      })
      for (const r of results.filter((r) => r.op !== 'skip')) {
        for (const id of r.removed) removeRecord(ctx.sql, id)
        for (const rec of r.upserted) upsertRecord(ctx.sql, r.zone!, accountId, rec)
        const verb = { create: 'Buat record', repoint: 'Ubah record', delete: 'Hapus record' }[r.op as 'create' | 'repoint' | 'delete']
        logActivity(ctx.sql, {
          account_id: accountId, kind: 'dns', action: r.done ? `${verb} (tunnel ${ready.tunnel.name})` : `${verb} gagal (tunnel ${ready.tunnel.name})`, target: r.hostname,
          before: r.current, after: r.done ? (r.upserted.length ? describe({ ...r.upserted[0]!, proxied: true }) : null) : r.error,
        })
      }
    })
    return { ok: true, version, dns: results.map(({ zone: _z, upserted: _u, removed: _r, ...r }) => r) }
  } catch (error) {
    return failed(error)
  }
}
