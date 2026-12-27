import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { ALL_TOOL_NAMES } from '@/features/sapabot/agent/tools'
import type { AgentSummary } from '@/features/sapabot/contract'

/** Agen Saya for everyone who signs in. The Pemilik's settings come from `/api/admin/sapabot/agent/settings`. */
export const GET: Handler<Env> = async c =>
  c.json<AgentSummary>({ ...(await database(c.env).sapabotAgentSummary()), allTools: [...ALL_TOOL_NAMES] })
