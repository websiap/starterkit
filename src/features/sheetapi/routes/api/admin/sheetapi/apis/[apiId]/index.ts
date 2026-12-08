import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { enablesWrites, parseApiId, parseApiPatch } from '@/features/sheetapi/contract'
import { GoogleClient } from '@/features/sheetapi/google-auth'
import { apiMissing, connectionChanged, editorRequired, googleFailure, googleSetup } from '@/features/sheetapi/management'

export const GET: Handler<Env> = async c => {
  const id = parseApiId(c.req.param('apiId'))
  const result = id && await database(c.env).sheetapiGetApiDetail(id)
  return result ? c.json(result) : apiMissing(c)
}

export const PATCH: Handler<Env> = async c => {
  const id = parseApiId(c.req.param('apiId'))
  if (!id) return apiMissing(c)
  const patch = parseApiPatch(await jsonInput(c))
  if (!patch) return c.json({ error: 'Pengaturan API tidak valid.' }, 400)
  const db = database(c.env)
  const api = await db.sheetapiGetApi(id)
  if (!api) return apiMissing(c)
  let revision: string | undefined
  if (enablesWrites(api, patch)) {
    const connection = await db.sheetapiGoogleConnection()
    if (!connection) return googleSetup(c)
    const email = connection.credentials.client_email
    try {
      if (!await new GoogleClient(connection).canEdit(api.spreadsheet_id)) return editorRequired(c, email, api.spreadsheet_id)
    } catch (error) {
      return googleFailure(c, error, { id: api.spreadsheet_id, email, editor: true })
    }
    revision = connection.revision
  }
  const result = await db.sheetapiUpdateApi(id, patch, revision)
  if (!('error' in result)) return c.json(result)
  return result.error === 'missing' ? apiMissing(c) : connectionChanged(c)
}

export const DELETE: Handler<Env> = async c => {
  const id = parseApiId(c.req.param('apiId'))
  return id && await database(c.env).sheetapiDeleteApi(id) ? c.json({ deleted: true }) : apiMissing(c)
}
