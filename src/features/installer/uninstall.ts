// Deleting a member's app from their Cloudflare account ("Hapus aplikasi"), with their own token, passed through and
// never stored. Server-side, not through the relay, so the relay still never deletes and only a Worker the member has
// recorded can be deleted (the route checks it). The Worker goes with its Durable Object data and secrets; custom
// domains left on it and, when asked, its recovery kit namespace are removed after it. R2 buckets and Vectorize indexes
// are kept: the installer never deletes data (Cloudflare deletes only empty buckets, and the files in them may still be
// wanted), and both are named in the answer.
import { CLOUDFLARE_API } from './relay'
import { kitNamespaceTitle, type UninstallResult } from './contract'

type Envelope<T> = { success?: boolean; result?: T }

async function cloudflare<T>(authorization: string, method: 'GET' | 'DELETE', path: string): Promise<{ status: number; result: T | null; ok: boolean }> {
  const response = await fetch(CLOUDFLARE_API + path, { method, headers: { Authorization: authorization }, redirect: 'manual', signal: AbortSignal.timeout(15000) })
  const body = await response.json<Envelope<T>>().catch(() => null)
  const ok = response.ok && body?.success === true
  return { status: response.status, result: ok ? body?.result ?? null : null, ok }
}


/** What is left to say, or an Indonesian message and status when the Worker could not be deleted (nothing changed). */
export async function uninstall(authorization: string, accountId: string, workerName: string, deleteKit: boolean): Promise<UninstallResult | { error: string; status: 403 | 502 }> {
  const base = `/accounts/${accountId}`
  const settings = await cloudflare<{ bindings?: { type?: string; bucket_name?: string; index_name?: string }[] }>(authorization, 'GET', `${base}/workers/scripts/${workerName}/settings`)
  // 404: already gone from the account (deleted in the dashboard); the rest still runs, so the record can go.
  if (!settings.ok && settings.status !== 404) return { error: 'Worker tidak bisa dibaca. Pastikan token Cloudflare masih berlaku dan punya izin mengubah Worker di akun ini.', status: 403 }
  const bindings = settings.result?.bindings ?? []
  const buckets = [...new Set(bindings.filter(binding => binding.type === 'r2_bucket' && typeof binding.bucket_name === 'string').map(binding => binding.bucket_name!))].sort()
  const indexes = [...new Set(bindings.filter(binding => binding.type === 'vectorize' && typeof binding.index_name === 'string').map(binding => binding.index_name!))].sort()

  if (settings.ok) {
    // force: the Worker defines its own Durable Object class, which would otherwise block the delete.
    const deleted = await cloudflare(authorization, 'DELETE', `${base}/workers/scripts/${workerName}?force=true`)
    if (!deleted.ok && deleted.status !== 404) return { error: 'Worker gagal dihapus dari Cloudflare. Tidak ada yang berubah; coba lagi.', status: 502 }
  }

  // Cloudflare normally detaches a deleted Worker's custom domains; any still listed are removed, and those that
  // cannot be (an OAuth token has no zone permission) are reported.
  const listed = await cloudflare<{ id?: string; hostname?: string; service?: string }[]>(authorization, 'GET', `${base}/workers/domains?service=${workerName}`)
  const domains: string[] = []
  for (const domain of (listed.result ?? []).filter(entry => entry.service === workerName && typeof entry.id === 'string' && /^[\w-]{1,64}$/.test(entry.id))) {
    const removed = await cloudflare(authorization, 'DELETE', `${base}/workers/domains/${domain.id}`)
    if (!removed.ok && removed.status !== 404) domains.push(String(domain.hostname ?? domain.id))
  }

  return { buckets, indexes, domains, kit: deleteKit ? await deleteKitNamespace(authorization, accountId, workerName) : 'kept' }
}

async function deleteKitNamespace(authorization: string, accountId: string, workerName: string): Promise<UninstallResult['kit']> {
  const title = kitNamespaceTitle(workerName)
  for (let page = 1; page <= 20; page++) {
    const list = await cloudflare<{ id: string; title: string }[]>(authorization, 'GET', `/accounts/${accountId}/storage/kv/namespaces?per_page=100&page=${page}`)
    if (!list.ok) return 'failed'
    const found = list.result?.find(namespace => namespace.title === title && /^[0-9a-f]{32}$/.test(namespace.id))
    if (found) return (await cloudflare(authorization, 'DELETE', `/accounts/${accountId}/storage/kv/namespaces/${found.id}`)).ok ? 'deleted' : 'failed'
    if ((list.result?.length ?? 0) < 100) return 'none'
  }
  return 'none'
}
