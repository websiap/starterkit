import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey } from '@/features/auth/http'
import type { Account } from '@/features/vaultkit/contract'
import { ACCESS_TOKEN_SECONDS, randomToken, sha256Hex, signAccessToken, verifyPassword } from '@/features/vaultkit/crypto'
import { accountKeys, baseUrl, identityError, kdfResponse, userDecryptionOptions } from '@/features/vaultkit/http'

const REFRESH_TOKEN_MS = 30 * 24 * 3600 * 1000

// OAuth token endpoint (form-urlencoded): `password` signs in with the master-password hash, `refresh_token` renews
// the access token. Wrong passwords are limited per email and address (SPEC
// "Security"); a refresh is not counted. 2FA and devices come later.
export async function POST(c: Context<Env>) {
  const form = c.req.header('Content-Type')?.includes('json') ? await c.req.json().catch(() => ({})) : await c.req.parseBody()
  const field = (name: string) => typeof form[name] === 'string' ? form[name] as string : ''
  const db = database(c.env)

  if (field('grant_type') === 'password') {
    const email = field('username').trim().toLowerCase().slice(0, 320)
    const client = clientKey(c)
    const attempt = await db.vaultkitLoginAttempt(email, client)
    if ('limited' in attempt) return identityError(c, attempt.limited, 'invalid_grant', 429)
    const { account } = attempt
    const valid = await verifyPassword(field('password'), account?.password_hash ?? null)
    if (!account || !valid) return identityError(c, 'Username or password is incorrect. Try again')
    await db.vaultkitLoginPassed(email, client)
    const refreshToken = randomToken()
    const saved = await db.vaultkitSaveRefreshToken(await sha256Hex(refreshToken), account.id, Date.now() + REFRESH_TOKEN_MS, account.security_stamp)
    if (!saved) return identityError(c, 'Username or password is incorrect. Try again')
    return tokenResponse(c, account, refreshToken)
  }
  if (field('grant_type') === 'refresh_token') {
    const refreshToken = field('refresh_token')
    const accountId = refreshToken ? await db.vaultkitRefreshTokenAccount(await sha256Hex(refreshToken)) : null
    const account = accountId ? await db.vaultkitAccount(accountId) : null
    if (!account) return identityError(c, 'Refresh token is invalid.')
    return tokenResponse(c, account, refreshToken)
  }
  return identityError(c, 'Unsupported grant type.', 'unsupported_grant_type')
}

async function tokenResponse(c: Context<Env>, account: Account, refreshToken: string) {
  const accessToken = await signAccessToken(c.env.AUTH_PEPPER, { sub: account.id, email: account.email, name: account.name, sstamp: account.security_stamp }, baseUrl(c))
  const kdf = kdfResponse(account)
  const decryption = userDecryptionOptions(account)
  return c.json({
    access_token: accessToken,
    expires_in: ACCESS_TOKEN_SECONDS,
    token_type: 'Bearer',
    refresh_token: refreshToken,
    scope: 'api offline_access',
    Key: account.key,
    PrivateKey: account.private_key,
    AccountKeys: accountKeys(account),
    Kdf: kdf.kdfType,
    KdfIterations: kdf.iterations,
    KdfMemory: kdf.memory,
    KdfParallelism: kdf.parallelism,
    ForcePasswordReset: false,
    ResetMasterPassword: false,
    MasterPasswordPolicy: { object: 'masterPasswordPolicy' },
    ApiUseKeyConnector: false,
    UserDecryptionOptions: decryption,
    unofficialServer: true,
  }, 200, { Pragma: 'no-cache' })
}
