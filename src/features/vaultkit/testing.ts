// Test helpers: a vault of a starter account, called as the web page (cookie, stamp) and as a Bitwarden client (Bearer).
import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { accountSession, bootstrapAdmin, call, loginName, ORIGIN } from '../../../tests/helpers'
import { database } from '@/server/db'

/** An EncString in shape only: the server never decrypts one. */
export const enc = (n: number | string) => `2.${btoa(`iv-${n}-padding!`)}|${btoa(`ciphertext-${n}`)}|${btoa(`mac-${n}-0123456789abcdef0123`)}`
export const HASH = btoa('client-master-password-hash-32by')
export const WRONG = btoa('another-master-password-hash-32b')
export const PUBLIC_KEY = btoa('x'.repeat(200))
export const SETUP = { masterPasswordHash: HASH, key: enc(1), kdf: 0, kdfIterations: 600_000, keys: { publicKey: PUBLIC_KEY, encryptedPrivateKey: enc(2) } }

export type Cipher = Record<string, unknown> & { id: string; folderId: string | null; revisionDate: string; deletedDate: string | null }
export type Contents = { stamp: string; ciphers: Cipher[]; folders: { id: string; name: string }[] }

export const token = (email: string, password = HASH) => exports.default.fetch(`${ORIGIN}/identity/connect/token`, {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'password', username: email, password, scope: 'api offline_access', client_id: 'cli' }),
})
export const refresh = (refreshToken: string) => exports.default.fetch(`${ORIGIN}/identity/connect/token`, {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
})

/** Runs a query in the database behind the Worker. */
export const query = <T extends Record<string, SqlStorageValue>>(statement: string, ...values: SqlStorageValue[]): Promise<T[]> =>
  runInDurableObject(database(env), (_db, state) => state.storage.sql.exec<T>(statement, ...values).toArray())

/** One person's vault. */
export async function vaultFor(cookie: string, email: string, setup: Record<string, unknown> = SETUP) {
  const made = await call('/api/vaultkit/setup', { method: 'POST', cookie, body: setup })
  if (made.status !== 200) throw new Error(`setup failed: ${made.status} ${await made.text()}`)
  const contents = async () => (await call('/api/vaultkit/vault', { cookie })).json<Contents>()
  const signIn = async (password = String(setup.masterPasswordHash)) => (await token(email, password)).json<{ access_token: string; refresh_token: string }>()
  let bearer = (await signIn()).access_token
  return {
    cookie, email, contents, signIn,
    /** A call of a Bitwarden client. */
    api: (path: string, method = 'GET', body?: unknown, as = bearer) => call(`/api${path}`, { method, body, headers: { Authorization: `Bearer ${as}`, Origin: 'chrome-extension://bitwarden' } }),
    /** Signs the client in again, after its token ended. */
    again: async (password?: string) => { bearer = (await signIn(password)).access_token },
    /** A call of the web page; a write names the stamp the vault has now, or the given one. */
    web: async (path: string, method = 'GET', body?: unknown, stamp?: string) =>
      call(`/api/vaultkit${path}`, { method, cookie, body, headers: method === 'GET' ? {} : { 'X-Vault-Stamp': stamp ?? (await contents()).stamp } }),
    importFile: async (body: unknown, stamp?: string) => {
      const form = new FormData()
      form.set('data', new File([typeof body === 'string' ? body : JSON.stringify(body)], 'import.json'))
      return exports.default.fetch(`${ORIGIN}/api/vaultkit/import`, { method: 'POST', body: form, headers: { Origin: ORIGIN, Cookie: cookie, 'X-Vault-Stamp': stamp ?? (await contents()).stamp } })
    },
  }
}
export type Vault = Awaited<ReturnType<typeof vaultFor>>

export async function owner(setup?: Record<string, unknown>) {
  const { cookie } = await bootstrapAdmin()
  return vaultFor(cookie, loginName('owner'), setup)
}
/** The owner's vault and another member's. */
export async function two() {
  const mine = await owner()
  return { mine, other: await vaultFor(await accountSession(mine.cookie, 'alice'), loginName('alice')) }
}
