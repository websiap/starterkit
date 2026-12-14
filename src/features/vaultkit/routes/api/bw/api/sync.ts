import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { bearerAccount, cipherResponse, folderResponse, profileResponse, unauthorized, userDecryptionOptions } from '@/features/vaultkit/http'

// The whole vault of the signed-in account, as clients load it after login and on every revision change.
export async function GET(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const { ciphers, folders } = await database(c.env).vaultkitVault(account.id)
  const decryption = userDecryptionOptions(account)
  return c.json({
    profile: profileResponse(account),
    folders: folders.map(folderResponse),
    collections: [],
    ciphers: ciphers.map(cipherResponse),
    domains: null,
    policies: [],
    sends: [],
    userDecryption: { masterPasswordUnlock: {
      kdf: { kdfType: account.kdf, iterations: account.kdfIterations, memory: account.kdfMemory, parallelism: account.kdfParallelism },
      masterKeyWrappedUserKey: account.key, masterKeyEncryptedUserKey: account.key, salt: account.email.toLowerCase(),
    } },
    UserDecryption: {
      MasterPasswordUnlock: decryption.MasterPasswordUnlock,
      TrustedDeviceOption: null,
      KeyConnectorOption: null,
      WebAuthnPrfOption: null,
      V2UpgradeToken: null,
      UserKeyId: account.user_key_id,
      Object: 'userDecryption',
    },
    UserDecryptionOptions: decryption,
    object: 'sync',
  })
}
