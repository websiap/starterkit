import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { taskCreateInput, type TaskKind } from '@/features/donations/contract'

// The CS task list (the "Tindak lanjut" prototype screen). `tab` is open (due now), later or done; `kind`
// filters. Opening the list sends nothing.
const TABS = ['open', 'later', 'done'] as const
const KINDS: TaskKind[] = ['new_donation', 'proof', 'success', 'receipt_link', 'followup', 'broadcast']

export const GET: Handler<Env> = async (c) => {
  const tabRaw = c.req.query('tab') ?? 'open'
  const tab = (TABS as readonly string[]).includes(tabRaw) ? tabRaw as (typeof TABS)[number] : 'open'
  const kindRaw = c.req.query('kind') ?? 'all'
  const kind = (kindRaw === 'all' || (KINDS as string[]).includes(kindRaw)) ? kindRaw as TaskKind | 'all' : 'all'
  const result = await database(c.env).donationsTasks(c.get('user').id, tab, kind)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ tasks: result })
}

/** `{ kind: 'receipt_link', donationId }` — a fresh invoice link as a compose task. */
export const POST: Handler<Env> = async (c) => {
  const input = taskCreateInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Input tugas tidak valid.' }, 400)
  const result = await database(c.env).donationsTaskCreate(c.get('user').id, input.donationId)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
