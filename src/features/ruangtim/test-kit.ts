// Helpers for the plugin's API tests (imported by *.test.ts only): a company with one person per role, JSON calls
// that answer status and body, and multipart uploads.
import { exports } from 'cloudflare:workers'
import { bootstrapAdmin, call, cookieOf, ORIGIN, PASSWORD as OWNER_PASSWORD } from '../../../tests/helpers'
import type { CreateInvitationsResult, Me } from './contract'

export const PASSWORD = 'Rahasia-123'

export type Session = { cookie: string; id: number; name: string }

/** Invites `email` with `role` (as `inviterCookie`; an `admin` only by the owner, whose password it sends), joins, and signs in. */
export async function joinAs(inviterCookie: string, email: string, role: string, fullName: string): Promise<Session> {
  const invited = await call('/api/ruangtim/invitations', { method: 'POST', cookie: inviterCookie, body: { text: email, role, current_password: OWNER_PASSWORD } })
  const body = await invited.json<CreateInvitationsResult>()
  const token = new URL(body.created[0]!.link).pathname.split('/').pop()!
  const joined = await call(`/api/ruangtim/gabung/${token}`, { method: 'POST', body: { fullName, password: PASSWORD } })
  if (joined.status !== 201) throw new Error(`join failed: ${joined.status} ${await joined.text()}`)
  const login = await call('/api/auth/login', { method: 'POST', body: { username: email, password: PASSWORD } })
  const cookie = cookieOf(login)
  const me = await (await call('/api/ruangtim/me', { cookie })).json<Me>()
  return { cookie, id: me.id, name: fullName }
}

export type Company = Record<'owner' | 'admin' | 'manager' | 'contributor' | 'member', Session>

/** The Super User and one person of each other role. */
export async function company(): Promise<Company> {
  const { cookie, user } = await bootstrapAdmin('rina')
  const owner = { cookie, id: user.id, name: 'Rina' }
  return {
    owner,
    admin: await joinAs(cookie, 'ade@example.test', 'admin', 'Ade Admin'),
    manager: await joinAs(cookie, 'mira@example.test', 'manager', 'Mira Manager'),
    contributor: await joinAs(cookie, 'koko@example.test', 'contributor', 'Koko Kontributor'),
    member: await joinAs(cookie, 'budi@example.test', 'member', 'Budi Anggota'),
  }
}

/** A JSON call answering `{ status, body }`. */
export async function api<T = any>(session: Session | string, path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: T }> {
  const response = await call(path, { method, cookie: typeof session === 'string' ? session : session.cookie, body })
  const text = await response.text()
  return { status: response.status, body: (text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T }
}

/** A multipart upload of one file to `path`. */
export function upload(session: Session, path: string, file: { name: string; type: string; bytes: Uint8Array }, fields: Record<string, string>) {
  const form = new FormData()
  form.set('file', new File([file.bytes as Uint8Array<ArrayBuffer>], file.name, { type: file.type }))
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return exports.default.fetch(new Request(ORIGIN + path, { method: 'POST', headers: { Origin: ORIGIN, Cookie: session.cookie }, body: form }))
}

/** Creates a room as `session` with the given members and template; answers its id. */
export async function room(session: Session, name: string, members: Session[] = [], template = 'daily', kind = 'project'): Promise<number> {
  const created = await api<{ id: number }>(session, '/api/ruangtim/rooms', 'POST', { name, kind, template, memberIds: members.map(member => member.id) })
  if (created.status !== 201) throw new Error(`room failed: ${created.status} ${JSON.stringify(created.body)}`)
  return created.body.id
}
