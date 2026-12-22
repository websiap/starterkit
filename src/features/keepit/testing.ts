// For the plugin's tests: the tRPC client the Karakeep app uses (batches, superjson, Bearer), sent to the Worker under
// test without an Origin or a cookie, as a phone does.
import { env, exports } from 'cloudflare:workers'
import { createTRPCClient, httpBatchLink, TRPCClientError } from '@trpc/client'
import superjson from 'superjson'
import { database } from '@/server/db'
import { ORIGIN, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { AppRouter } from './router'

/** Inputs as the app sends them: the router's types describe what the parsers make of them. */
type Loose<T> = T extends { query: (...args: never[]) => infer R } ? { query: (input?: unknown) => R }
  : T extends { mutate: (...args: never[]) => infer R } ? { mutate: (input?: unknown) => R }
  : { [K in keyof T]: Loose<T[K]> }

/** `requests` collects what was sent, to check batching. */
export function appClient(key?: string, requests: Request[] = [], ip?: string) {
  const client = createTRPCClient<AppRouter>({
    links: [httpBatchLink({
      url: `${ORIGIN}/api/trpc`,
      maxURLLength: 4000,
      transformer: superjson,
      headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(ip ? { 'CF-Connecting-IP': ip } : {}) },
      fetch: (url, options) => {
        const request = new Request(url as string, options as RequestInit)
        requests.push(request)
        return exports.default.fetch(request)
      },
    })],
  })
  return client as unknown as Loose<typeof client>
}

/** What a failed call answered: `{ code, message }`. */
export async function failure(call: Promise<unknown>): Promise<{ code: unknown; message: string }> {
  const error = await call.then(() => null, (error: unknown) => error)
  if (!(error instanceof TRPCClientError)) throw new Error(`Expected a tRPC error, got ${String(error)}`)
  return { code: (error.data as { code?: string } | undefined)?.code, message: error.message }
}

/** An API key of an account. */
export const keyOf = async (userId: number, name = 'Phone') => (await database(env).keepitCreateApiKey(userId, name)).key

/** Two accounts, each with the app signed in: the owner of what a test makes, and somebody else. */
export async function twoUsers() {
  const admin = await bootstrapAdmin()
  const cookie = await accountSession(admin.cookie, 'alice')
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()
  return {
    app: appClient(await keyOf(admin.user.id)), other: appClient(await keyOf(user.id)),
    adminCookie: admin.cookie, userId: admin.user.id, otherId: user.id,
  }
}
