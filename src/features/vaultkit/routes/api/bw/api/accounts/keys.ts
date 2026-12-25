import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { accountKeys, bearerAccount, errorModel, unauthorized } from '@/features/vaultkit/http'

export async function GET(c: Context<Env>) {
  const account = await bearerAccount(c)
  return account ? c.json({ key: account.key, publicKey: account.public_key, privateKey: account.private_key, accountKeys: accountKeys(account), object: 'keys' }) : unauthorized(c)
}

// For accounts that have no key pair yet; every vault gets one when it is turned on, and replacing it would lose data.
export const POST = async (c: Context<Env>) => await bearerAccount(c) ? errorModel(c, 'Akun ini sudah punya pasangan kunci.') : unauthorized(c)
