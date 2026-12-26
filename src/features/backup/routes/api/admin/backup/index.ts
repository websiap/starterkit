import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { hasBucket } from '@/features/backup/bucket'
import type { BackupInfo } from '@/features/backup/contract'

export const GET: Handler<Env> = async c => {
  const result = await database(c.env).backupInfo(sessionToken(c))
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ ...result, files: hasBucket(c.env) } satisfies BackupInfo)
}
