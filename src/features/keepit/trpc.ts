// The tRPC setup the Karakeep app talks to: superjson, and a Bearer API key instead of a session. Error messages are
// in English, like the app. Procedures are in router.ts.
import { initTRPC, TRPCError, type AnyRouter } from '@trpc/server'
import { fetchRequestHandler } from '@trpc/server/adapters/fetch'
import superjson from 'superjson'
import type { AuthUser } from '@/features/auth/contract'
import { isBusy } from '@/server/lock'
import type { Failure } from './failure'

/** Where the starter serves /api/trpc: the plugin's serverApi prefix, then the path the app calls. */
const ENDPOINT = '/api/keepit-app/api/trpc'

export type Context = {
  env: Cloudflare.Env
  /** The address the app reached this server at. */
  origin: string
  /** Who is calling, for attempt limits (auth/http.ts). */
  clientKey: string
  /** The account behind the request's API key, or null without a valid one. */
  user: AuthUser | null
  /** The id of that key. */
  apiKeyId: string | null
}

const t = initTRPC.context<Context>().create({
  transformer: superjson,
  // Otherwise tRPC guesses from the environment, and adds a stack trace to every error when it guesses development.
  isDev: false,
  errorFormatter: ({ shape, error }) =>
    error.code === 'INTERNAL_SERVER_ERROR' ? { ...shape, message: 'Internal server error' } : shape,
})

export const router = t.router

export const publicProcedure = t.procedure.use(async ({ next }) => {
  const result = await next()
  if (!result.ok && isBusy(result.error.cause)) {
    throw new TRPCError({ code: 'SERVICE_UNAVAILABLE', message: 'The server is making a backup. Try again in a moment.' })
  }
  return result
})

/** Needs a valid API key. No message of our own: the app compares the default one, `UNAUTHORIZED`. */
export const authed = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.user || !ctx.apiKeyId) throw new TRPCError({ code: 'UNAUTHORIZED' })
  return next({ ctx: { ...ctx, user: ctx.user, apiKeyId: ctx.apiKeyId } })
})

/** What a Durable Object method answered, or its failure as a tRPC error. */
export function ok<T>(result: T): Exclude<T, Failure> {
  if (typeof result === 'object' && result !== null && 'error' in result) {
    const { error, message } = result as Failure
    throw new TRPCError({ code: error, message })
  }
  return result as Exclude<T, Failure>
}

/** Answers one tRPC request (a batch too). `createContext` runs once per request. */
export const serve = (appRouter: AnyRouter, req: Request, createContext: () => Promise<Context>) =>
  fetchRequestHandler({
    endpoint: ENDPOINT, req, router: appRouter, createContext,
    onError: ({ error, path }) => {
      if (error.code === 'INTERNAL_SERVER_ERROR') console.error(`tRPC ${path ?? ''}`, error.cause ?? error)
    },
  })
