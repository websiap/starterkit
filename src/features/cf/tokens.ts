// Checking a pasted token (docs/cf-manager/SPEC.md "Tokens and accounts"). Runs in the Worker, where the route already
// holds the plain token: Cloudflare is asked what it reaches and the token is sealed, then one write RPC stores the
// result. A stored token is only ever opened inside the Durable Object.
import { CfError } from './api'
import type { LegacyRow } from './contract'
import { sealToken, type Sealed } from './crypto'
import { discover, type Scan } from './discover'

export type Checked = { ok: true; last4: string; sealed: Sealed; scans: Scan[] }
export type Refused = { ok: false; status: 422 | 502; error: string }

/** Asks Cloudflare what the token reaches. A refusal becomes a 422, a failure to reach Cloudflare a 502. */
export async function checkToken(env: Cloudflare.Env, token: string): Promise<Checked | Refused> {
  let scans: Scan[]
  try {
    scans = await discover(token)
  } catch (error) {
    if (error instanceof CfError && (error.denied || error.status === 400)) return { ok: false, status: 422, error: 'Cloudflare menolak token ini. Periksa lagi, atau buat token baru dengan link di halaman ini.' }
    if (error instanceof CfError) return { ok: false, status: 502, error: error.message }
    throw error
  }
  return { ok: true, last4: token.slice(-4), sealed: await sealToken(env, token), scans }
}

/** Rows of the old D1 grouped by token value, each group labeled with its first row's name. */
export function groupLegacy(rows: LegacyRow[]): { label: string; token: string }[] {
  const groups = new Map<string, string>()
  for (const row of rows) if (!groups.has(row.api_token)) groups.set(row.api_token, row.name)
  return [...groups].map(([token, label]) => ({ label, token }))
}
