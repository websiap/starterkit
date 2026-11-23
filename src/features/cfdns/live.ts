// Live DNS calls (docs/cf-manager/SPEC.md "DNS"): the zone page reads Cloudflare, never the snapshot, and every write
// goes to Cloudflare first, then to the snapshot and the activity log. Runs inside the Durable Object.
import type { RpcContext } from '@/server/plugin'
import { cfAll, CfError, cfFetch } from '@/features/cf/api'
import { openToken } from '@/features/cf/crypto'
import { logActivity, sealedFor } from '@/features/cf/server'
import type { Perm } from '@/features/cf/contract'
import { cfBody, describe, PROXIABLE, tunnelOf, type DnsRecord, type RecordInput, type RecordType, type ZoneRecords } from './contract'
import { removeRecord, upsertRecord, workerDomains, zoneOf, type CfRecord } from './server'

export type Failure = { ok: false; status: 403 | 404 | 409 | 422 | 502; error: string }
const missing: Failure = { ok: false, status: 404, error: 'Domain tidak ditemukan di akun ini.' }

type Zone = NonNullable<ReturnType<typeof zoneOf>>
type Ready = { ok: true; zone: Zone; token: string; canEdit: boolean }

/** The zone, checked against the account, and the account's token, opened. */
async function prepare(ctx: RpcContext, accountId: string, zoneId: string, needEdit: boolean): Promise<Ready | Failure> {
  const zone = zoneOf(ctx.sql, accountId, zoneId)
  const sealed = zone ? sealedFor(ctx.sql, accountId) : null
  if (!zone || !sealed) return missing
  if (sealed.status !== 'ok') return { ok: false, status: 403, error: 'Cloudflare menolak token akun ini. Ganti tokennya di halaman Akun & token.' }
  const canEdit = (JSON.parse(zone.perms) as Perm[]).includes('dns')
  if (needEdit && !canEdit) return { ok: false, status: 403, error: 'Token kurang izin: DNS.' }
  return { ok: true, zone, token: await openToken(ctx.env, sealed), canEdit }
}

const failed = (error: unknown): Failure => {
  if (error instanceof CfError) return { ok: false, status: error.status === 404 ? 404 : error.status === 400 || error.denied ? 422 : 502, error: error.status === 400 && error.detail ? `Cloudflare: ${error.detail}` : error.message }
  throw error
}

function toRecord(r: CfRecord, workers: Map<string, string>): DnsRecord {
  return {
    id: r.id, type: r.type as RecordType, name: r.name, content: r.content, proxied: !!r.proxied,
    proxiable: r.proxiable ?? PROXIABLE.includes(r.type as RecordType), ttl: r.ttl, priority: r.priority ?? null, data: r.data ?? null,
    tunnel: tunnelOf(r.type, r.content), worker: workers.get(r.name.toLowerCase()) ?? null,
  }
}

const PER_PAGE = 500

/** Every record of a zone, live. A read: it writes nothing. */
export async function listRecords(ctx: RpcContext, accountId: string, zoneId: string): Promise<({ ok: true } & ZoneRecords) | Failure> {
  const ready = await prepare(ctx, accountId, zoneId, false)
  if (!ready.ok) return ready
  try {
    const records = await cfAll<CfRecord>(ready.token, `/zones/${zoneId}/dns_records`, PER_PAGE)
    const workers = workerDomains(ctx.sql, accountId)
    const { zone } = ready
    return { ok: true, zone: { zone_id: zone.zone_id, name: zone.name, account_id: zone.account_id, account_name: zone.account_name }, canEdit: ready.canEdit, records: records.map((r) => toRecord(r, workers)) }
  } catch (error) {
    return failed(error)
  }
}

type Done = { ok: true; record: DnsRecord | null }

/**
 * Creates (no `recordId`), changes, or deletes (`input` null) a record. The zone check and the reading of the token
 * happen under the lock, so the method takes it even when it stops early; Cloudflare is called outside it; the snapshot
 * and the log are written in one step after. A tunnel's CNAME is refused: it belongs to the Tunnel page.
 */
export async function writeRecord(ctx: RpcContext, accountId: string, zoneId: string, recordId: string | null, input: RecordInput | null): Promise<Done | Failure> {
  const ready = await ctx.write(() => prepare(ctx, accountId, zoneId, true))
  if (!ready.ok) return ready
  const { token, zone } = ready
  try {
    const before = recordId ? await cfFetch<CfRecord>(token, `/zones/${zoneId}/dns_records/${recordId}`) : null
    if (before && tunnelOf(before.type, before.content)) return { ok: false, status: 409, error: 'Record ini dikelola tunnel. Ubah atau hapus dari halaman Tunnel.' }
    if (before && input && before.type !== input.type) return { ok: false, status: 422, error: 'Tipe record tidak bisa diubah. Hapus lalu buat yang baru.' }
    const body = input ? JSON.stringify(cfBody(input, zone.name)) : undefined
    const after = !input ? null
      : recordId ? await cfFetch<CfRecord>(token, `/zones/${zoneId}/dns_records/${recordId}`, { method: 'PATCH', body })
      : await cfFetch<CfRecord>(token, `/zones/${zoneId}/dns_records`, { method: 'POST', body })
    if (!input) await cfFetch(token, `/zones/${zoneId}/dns_records/${recordId}`, { method: 'DELETE' })
    await ctx.write(() => {
      if (after) upsertRecord(ctx.sql, zoneId, accountId, after)
      else if (recordId) removeRecord(ctx.sql, recordId)
      const r = after ?? before!
      logActivity(ctx.sql, {
        account_id: accountId, kind: 'dns', action: !before ? 'Buat record' : after ? 'Ubah record' : 'Hapus record', target: r.name,
        before: before ? describe(before) : null, after: after ? describe(after) : null,
      })
    })
    return { ok: true, record: after ? toRecord(after, workerDomains(ctx.sql, accountId)) : null }
  } catch (error) {
    return failed(error)
  }
}
