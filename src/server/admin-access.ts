// What an admin may do beyond the role check: each enabled plugin's `adminAccess` hook (src/server/plugin.ts).
import type { AuthUser } from '@/features/auth/contract'
import type { AdminRequest } from './plugin'
import { plugins } from './plugins'

/** The first plugin's reason to refuse this admin's request, or null when every plugin allows it (or none has the hook). */
export async function adminRefusal(env: Cloudflare.Env, user: AuthUser, request: AdminRequest): Promise<string | null> {
  for (const plugin of plugins.active) {
    const refusal = await plugin.adminAccess?.(env, user, request)
    if (refusal) return refusal
  }
  return null
}
