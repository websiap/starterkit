import type { Context } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { TOKEN_TOUCH_INTERVAL } from './contract'
import { GoogleClient, googleV1 } from './google-auth'

function requestToken(c: Context<Env>, query: URLSearchParams): string | null {
  const header = c.req.header('X-Private-Api-Key')
  if (header !== undefined) return header.trim()
  const authorization = c.req.header('Authorization')
  if (authorization !== undefined) return /^Bearer\s+(.+)$/i.exec(authorization)?.[1]?.trim() ?? ''
  return query.get('key')
}

export function v1(handler: (c: Context<Env>, google: GoogleClient, query: URLSearchParams) => Promise<Response>, docs = false) {
  return googleV1(async c => {
    const query = new URL(c.req.url).searchParams
    const db = database(c.env)
    const token = requestToken(c, query)
    if (token === null) {
      const account = docs && await db.sheetapiPublicDocs() ? await db.sheetapiAccountAccess() : null
      if (!account) return c.json({ error: 'Unauthorized' }, 401)
      return handler(c, new GoogleClient(account), query)
    }
    const access = await db.sheetapiResolveToken(token)
    if (!access) return c.json({ error: 'Unauthorized' }, 401)
    if (access.lastUsedAt === null || Math.floor(Date.now() / 1000) - access.lastUsedAt >= TOKEN_TOUCH_INTERVAL) {
      c.executionCtx.waitUntil(db.sheetapiTouchToken(access.tokenId).catch(() => {}))
    }
    return handler(c, new GoogleClient(access), query)
  })
}
