// Helpers for the MCP tests. Only tests import this file.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { CLIENT_PRESETS } from './clients'
import { issueGrant, type Issued } from './server'
import type { McpScope } from './contract'

export const CLAUDE = CLIENT_PRESETS.find(preset => preset.id === 'claude')!.clientId
export const CHATGPT = CLIENT_PRESETS.find(preset => preset.id === 'chatgpt')!.clientId
export const BASE_URL = 'https://app.example.com'

/** Runs `callback` inside the main Durable Object, where `storage.sql` and the instance live. */
export const inMain = <R>(callback: (state: DurableObjectState) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state))

/** Saves MCP settings through the real settings route, as an admin. */
export const saveMcp = (admin: string, changes: Record<string, unknown>) => call('/api/admin/settings/mcp', { method: 'PUT', cookie: admin, body: { changes } })

export const latestUserId = () => inMain(state => state.storage.sql.exec<{ id: number }>('SELECT max(id) AS id FROM users').one().id)

/** An admin and a member who may use MCP: enabled, with the Claude preset allowed. Resolves to session cookies and IDs. */
export async function mcpWorld() {
  const admin = await bootstrapAdmin()
  const alice = await accountSession(admin.cookie, 'alice')
  const aliceId = await latestUserId()
  const saved = await saveMcp(admin.cookie, { 'mcp.enabled': true, 'mcp.baseUrl': BASE_URL, 'mcp.allowedClients': ['claude'] })
  if (saved.status !== 200) throw new Error(`settings failed: ${saved.status} ${await saved.text()}`)
  return { admin: admin.cookie, adminId: admin.user.id, alice, aliceId }
}

/** Starts a grant the way the OAuth code exchange will (the real issuance function, not hand-inserted rows). */
export const issue = (userId: number, scopes: McpScope[] = ['mcp:read'], clientId = CLAUDE): Promise<Issued> =>
  inMain(async state => {
    const result = await issueGrant(state.storage, { userId, clientId, scopes })
    if ('error' in result) throw new Error(`issue failed: ${result.error}`)
    return result
  })

/** The real RPC the Worker calls for each MCP request. */
export const authenticate = (token: string) => database(env).mcpAuthenticate(token)
