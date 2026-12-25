import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { cipherResponse, folderResponse } from '@/features/vaultkit/http'
import { refused } from '@/features/vaultkit/web-routes'

// Everything in the vault, encrypted, for the web vault to open in the browser.
export async function GET(c: Context<Env>) {
  const vault = await database(c.env).vaultkitWebVault(c.get('user').id)
  return typeof vault === 'string' ? refused(c, vault) : c.json({ stamp: vault.stamp, ciphers: vault.ciphers.map(cipherResponse), folders: vault.folders.map(folderResponse) })
}
