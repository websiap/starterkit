// The recovery kit in the user's own account (Q6 of the installer's plan): one Workers KV namespace per app,
// `<worker>-kit`, bound to no Worker, holding the kit under one key. The installer never keeps a copy; the user reads it
// back through the relay with their own token. KV is on the Workers free plan without turning anything on, unlike R2.
import { WORKER_NAME } from '../contract'
import { ok, type Cf } from './cloudflare'
import { accountSubdomain } from './install'
import { isKitData, mergeKit, SETUP_CODE, type KitData } from './secrets'

export const KIT_KEY = 'kit'
export const kitNamespaceTitle = (workerName: string) => `${workerName}-kit`

type Namespace = { id: string; title: string }
const PER_PAGE = 100

/** The kit namespace of `workerName`, or null when the account has none. */
export async function findKitNamespace(cf: Cf, accountId: string, workerName: string): Promise<string | null> {
  const title = kitNamespaceTitle(workerName)
  for (let page = 1; page <= 20; page++) {
    const list = ok<Namespace[]>(await cf({ method: 'GET', path: `/accounts/${accountId}/storage/kv/namespaces?per_page=${PER_PAGE}&page=${page}` }), 'Membaca namespace KV') ?? []
    const found = list.find(namespace => namespace.title === title)
    if (found) return found.id
    if (list.length < PER_PAGE) return null
  }
  return null
}

async function readFrom(cf: Cf, accountId: string, namespace: string): Promise<KitData | null> {
  const response = await cf({ method: 'GET', path: `/accounts/${accountId}/storage/kv/namespaces/${namespace}/values/${KIT_KEY}`, raw: true })
  if (response.status === 404) return null
  const value = ok<unknown>(response, 'Membaca kit pemulihan')
  return isKitData(value) ? value : null
}

/** The kit kept for `workerName`, or null when there is none. */
export async function readKit(cf: Cf, accountId: string, workerName: string): Promise<KitData | null> {
  const namespace = await findKitNamespace(cf, accountId, workerName)
  return namespace ? await readFrom(cf, accountId, namespace) : null
}

/** Use the current Cloudflare address, never a destination from the page URL or from the kit. */
export async function setupLink(cf: Cf, accountId: string, workerName: string, kit: KitData | null): Promise<string | null> {
  if (kit?.accountId !== accountId || kit.workerName !== workerName || !WORKER_NAME.test(workerName)) return null
  const code = kit.secrets.find(secret => secret.name === SETUP_CODE)?.value
  if (!code || code.length > 256) return null
  const subdomain = await accountSubdomain(cf, accountId)
  if (!subdomain || !WORKER_NAME.test(subdomain)) throw new Error('Akun ini tidak punya alamat workers.dev yang valid.')
  return `https://${workerName}.${subdomain}.workers.dev/setup#${new URLSearchParams({ setup: code })}`
}

/**
 * Keeps `kit` in the account: on top of the kit kept before for an upgrade (`merge`, which adds secrets), in its place
 * for a new install (a kit left by an install that never finished holds other values). Safe to repeat. Throws (a
 * CfError) when the token may not use KV; the page then asks the user to download the kit instead.
 */
export async function saveKit(cf: Cf, accountId: string, kit: KitData, merge: boolean): Promise<KitData> {
  let namespace = await findKitNamespace(cf, accountId, kit.workerName)
  if (!namespace) {
    const created = ok<Namespace>(await cf({ method: 'POST', path: `/accounts/${accountId}/storage/kv/namespaces`, json: { title: kitNamespaceTitle(kit.workerName) } }), 'Membuat namespace KV')
    namespace = created.id
  }
  const merged = merge ? mergeKit(await readFrom(cf, accountId, namespace), kit) : kit
  ok(await cf({ method: 'PUT', path: `/accounts/${accountId}/storage/kv/namespaces/${namespace}/values/${KIT_KEY}`, json: merged }), 'Menyimpan kit pemulihan')
  return merged
}
