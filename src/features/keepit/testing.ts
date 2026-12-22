// For the plugin's tests: the tRPC client the Karakeep app uses (batches, superjson, Bearer), sent to the Worker under
// test without an Origin or a cookie, as a phone does.
import { env, exports } from 'cloudflare:workers'
import { createTRPCClient, httpBatchLink, TRPCClientError } from '@trpc/client'
import superjson from 'superjson'
import { database } from '@/server/db'
import { ORIGIN } from '../../../tests/helpers'
import type { AppRouter } from './router'

/** `requests` collects what was sent, to check batching. */
export function appClient(key?: string, requests: Request[] = []) {
  return createTRPCClient<AppRouter>({
    links: [httpBatchLink({
      url: `${ORIGIN}/api/trpc`,
      maxURLLength: 4000,
      transformer: superjson,
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      fetch: (url, options) => {
        const request = new Request(url as string, options as RequestInit)
        requests.push(request)
        return exports.default.fetch(request)
      },
    })],
  })
}

/** What a failed call answered: `{ code, message }`. */
export async function failure(call: Promise<unknown>): Promise<{ code: unknown; message: string }> {
  const error = await call.then(() => null, (error: unknown) => error)
  if (!(error instanceof TRPCClientError)) throw new Error(`Expected a tRPC error, got ${String(error)}`)
  return { code: (error.data as { code?: string } | undefined)?.code, message: error.message }
}

/** An API key of an account. */
export const keyOf = async (userId: number, name = 'Phone') => (await database(env).keepitCreateApiKey(userId, name)).key
