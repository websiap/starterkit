import { call, cookieOf, PASSWORD as ADMIN_PASSWORD } from '../../tests/helpers'

// The shared tests' account helpers. People join through invitation links: an admin invites by email with a company
// role (`admin` → Administrator, otherwise Anggota), and the person sets their name and password on /gabung/<token>.

const emailOf = (name: string) => `${name}@example.test`
const PASSWORD = 'Permanent-member-123!'

/**
 * Invites `name` (as `bootstrapAdmin`, whose own password an admin's invitation needs) and joins through the link: two writes. The invitation's response is returned when it fails (a
 * backup holding the lock answers 503 there), otherwise the join's.
 */
export async function addAccount(adminCookie: string, name: string, role: 'member' | 'admin' = 'member') {
  const invited = await call('/api/ruangtim/invitations', { method: 'POST', cookie: adminCookie, body: { text: emailOf(name), role, current_password: ADMIN_PASSWORD } })
  if (!invited.ok) return invited
  const { created: [invitation] } = await invited.json<{ created: { link: string }[] }>()
  if (!invitation) throw new Error(`addAccount made no invitation for ${name}`)
  const token = new URL(invitation.link).pathname.split('/').pop()
  return call(`/api/ruangtim/gabung/${token}`, { method: 'POST', body: { fullName: name, password: PASSWORD } })
}

/** Adds `name` and signs in. Returns the session cookie. */
export async function accountSession(adminCookie: string, name = 'alice', role: 'member' | 'admin' = 'member') {
  const joined = await addAccount(adminCookie, name, role)
  if (!joined.ok) throw new Error(`addAccount failed: ${joined.status} ${await joined.text()}`)
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: emailOf(name), password: PASSWORD } }))
}
