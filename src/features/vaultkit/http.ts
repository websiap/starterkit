import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { MAX_IMPORT_BYTES, MAX_ITEM_BYTES, type Account, type CipherRow, type FolderRow } from './contract'
import { verifyAccessToken } from './crypto'

// Request and response helpers of the vault API: the shapes Bitwarden clients expect (camelCase, with the PascalCase
// aliases some clients still read), and the Bearer check of every `/api/bw/api/**` route.

export const PREFIX = '/api/bw'
export const SERVER_VERSION = '2026.6.0'

/**
 * `https://host`: the server URL a client enters. Requests at the root reach the routes under `/api/bw` (the plugin's
 * `rootPaths`); a client set to `https://host/api/bw` works too.
 */
export const baseUrl = (c: Context<Env>) => new URL(c.req.url).origin

export function errorModel(c: Context<Env>, message: string, status: 400 | 401 | 403 | 404 | 409 | 413 | 429 = 400) {
  return c.json({ message, validationErrors: null, object: 'error', ErrorModel: { Message: message, Object: 'error' } }, status)
}

export function identityError(c: Context<Env>, message: string, error = 'invalid_grant', status: 400 | 401 | 429 = 400) {
  return c.json({ error, error_description: message, ErrorModel: { Message: message, Object: 'error' } }, status, { Pragma: 'no-cache' })
}

/** The account of the request's Bearer token, or null (the caller answers 401). A changed security stamp logs out. */
export async function bearerAccount(c: Context<Env>): Promise<Account | null> {
  const token = /^Bearer\s+(.+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
  if (!token) return null
  const claims = await verifyAccessToken(c.env.AUTH_PEPPER, token)
  if (!claims) return null
  const account = await database(c.env).vaultkitAccount(claims.sub)
  return account && account.security_stamp === claims.sstamp ? account : null
}

/** The account for a write that must not outlive its token (`forBearer`). */
export const bearerOf = (account: Account) => ({ id: account.id, stamp: account.security_stamp })

export const unauthorized = (c: Context<Env>) => c.json({ message: 'Unauthorized', object: 'error' }, 401)

export function kdfResponse(account: Pick<Account, 'kdf' | 'kdfIterations' | 'kdfMemory' | 'kdfParallelism'>) {
  return { kdfType: account.kdf, iterations: account.kdfIterations, memory: account.kdfMemory, parallelism: account.kdfParallelism }
}

export function accountKeys(account: Account) {
  return {
    publicKeyEncryptionKeyPair: { wrappedPrivateKey: account.private_key, publicKey: account.public_key, signedPublicKey: null, object: 'publicKeyEncryptionKeyPair' },
    signatureKeyPair: null,
    securityState: null,
    object: 'privateKeys',
  }
}

export function userDecryptionOptions(account: Account) {
  const kdf = kdfResponse(account)
  return {
    HasMasterPassword: true,
    MasterPasswordUnlock: {
      Kdf: { KdfType: kdf.kdfType, Iterations: kdf.iterations, Memory: kdf.memory, Parallelism: kdf.parallelism },
      MasterKeyEncryptedUserKey: account.key,
      MasterKeyWrappedUserKey: account.key,
      Salt: account.email.toLowerCase(),
      Object: 'masterPasswordUnlock',
    },
    TrustedDeviceOption: null,
    KeyConnectorOption: null,
    WebAuthnPrfOption: null,
    Object: 'userDecryptionOptions',
  }
}

export function profileResponse(account: Account) {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    emailVerified: true,
    premium: true,
    premiumFromOrganization: false,
    usesKeyConnector: false,
    masterPasswordHint: null,
    culture: 'en-US',
    twoFactorEnabled: false,
    key: account.key,
    privateKey: account.private_key,
    accountKeys: accountKeys(account),
    securityStamp: account.security_stamp,
    organizations: [],
    providers: [],
    providerOrganizations: [],
    forcePasswordReset: false,
    avatarColor: null,
    creationDate: account.created_at,
    verifyDevices: false,
    object: 'profile',
  }
}

/** The fields a client sends that the server computes itself; never stored. */
const COMPUTED = ['id', 'organizationId', 'collectionIds', 'creationDate', 'revisionDate', 'deletedDate', 'lastKnownRevisionDate', 'organizationUseTotp', 'object', 'edit', 'viewPassword', 'attachments', 'permissions']

/** The client's cipher JSON without server-computed fields, for storage. */
export function cipherData(body: Record<string, unknown>): string {
  const data = { ...body }
  for (const key of COMPUTED) delete data[key]
  return JSON.stringify(data)
}

export function cipherResponse(row: CipherRow) {
  const data = JSON.parse(row.data) as Record<string, unknown>
  return {
    ...data,
    id: row.id,
    folderId: row.folder_id,
    organizationId: null,
    organizationUseTotp: false,
    favorite: data.favorite === true,
    reprompt: typeof data.reprompt === 'number' ? data.reprompt : 0,
    creationDate: row.created_at,
    revisionDate: row.updated_at,
    deletedDate: row.deleted_at,
    archivedDate: typeof data.archivedDate === 'string' ? data.archivedDate : null,
    edit: true,
    viewPassword: true,
    permissions: { delete: true, restore: true },
    collectionIds: [],
    attachments: null,
    object: 'cipherDetails',
  }
}

export const folderResponse = (row: FolderRow) => ({ id: row.id, name: row.name, revisionDate: row.updated_at, creationDate: row.created_at, object: 'folder' })

export function configResponse(c: Context<Env>) {
  const base = baseUrl(c)
  return {
    version: SERVER_VERSION,
    gitHash: 'vaultkit',
    server: { name: 'VaultKit', url: base },
    environment: { cloudRegion: 'self-hosted', vault: base, api: `${base}/api`, identity: `${base}/identity`, notifications: `${base}/notifications`, icons: base, sso: '' },
    push: { pushTechnology: 0, vapidPublicKey: null },
    communication: null,
    settings: { disableUserRegistration: true },
    featureStates: { 'cipher-key-encryption': false },
    object: 'config',
  }
}

/**
 * What the routes that take items export: the starter then lets a body through up to here, a little above what the route itself
 * takes, so the 413 has the shape clients read (`tooLarge`) instead of the starter's.
 */
export const ITEM_UPLOAD = { maxSize: MAX_IMPORT_BYTES + 8 * 1024 * 1024 }

/** The JSON body as an object, null when it is not one, or `too-large` over `limit` bytes. */
export async function limitedBody(c: Context<Env>, limit = MAX_ITEM_BYTES): Promise<Record<string, unknown> | null | 'too-large'> {
  if (Number(c.req.header('Content-Length') ?? 0) > limit) return 'too-large'
  const bytes = await c.req.arrayBuffer().catch(() => null)
  if (!bytes) return null
  if (bytes.byteLength > limit) return 'too-large'
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes)) as unknown
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null
  } catch { return null }
}
export const tooLarge = (c: Context<Env>) => errorModel(c, 'Data yang dikirim terlalu besar.', 413)

/** The JSON body as an object, or null. */
export async function jsonBody(c: Context<Env>): Promise<Record<string, unknown> | null> {
  const body = await c.req.json().catch(() => null) as unknown
  return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null
}
