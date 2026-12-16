import type { AuthUser } from '@/features/auth/contract'
import { defineTool, type ToolConsent } from '@/server/tool'
import { t } from '@/locale'

// Tools of the auth plugin (docs/mcp/SPEC.md 5): only the caller's own profile. Account changes, credentials and the
// user list stay in the browser.

/** The consent page's words for these tools (`ToolConsent`). */
export const consent: ToolConsent = { read: t('Membaca profil akun Anda.') }

export default {
  'auth.me': defineTool<Record<string, never>, AuthUser>({
    description: 'Read the profile of the account this connection acts for: username, display name, role and whether a password change is pending. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        username: { type: 'string' },
        display_name: { type: 'string' },
        avatar_url: { type: 'string' },
        email: { type: 'string' },
        has_password: { type: 'boolean' },
        role: { type: 'string', enum: ['admin', 'member'] },
        must_change_password: { type: 'boolean' },
        active: { type: 'boolean' },
        created_at: { type: 'string' },
      },
      required: ['id', 'username', 'role', 'must_change_password', 'active', 'created_at'],
      additionalProperties: false,
    },
    parse: () => ({}),
    // The authenticated user is already the live projection `/api/auth/me` returns: nothing to look up.
    run: async (_db, user) => ({ data: user }),
  }),
}
