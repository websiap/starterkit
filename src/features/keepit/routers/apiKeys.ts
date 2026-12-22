import { TRPCError } from '@trpc/server'
import { database } from '@/server/db'
import { parseApiKey, parseExchange, parseId } from '../contract'
import { authed, ok, publicProcedure, router } from '../trpc'

export const apiKeys = router({
  exchange: publicProcedure.input(parseExchange).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitExchangeKey(input, ctx.clientKey))),
  validate: publicProcedure.input(parseApiKey).mutation(async ({ ctx, input }) => {
    ok(await database(ctx.env).keepitValidateKey(input.apiKey, ctx.clientKey))
    return { success: true }
  }),
  /** Signing out. A key ends only itself; the "Kunci API" page ends any of the user's. */
  revoke: authed.input(parseId).mutation(async ({ ctx, input }) => {
    if (input.id !== ctx.apiKeyId) throw new TRPCError({ code: 'FORBIDDEN', message: 'A key can only revoke itself.' })
    ok(await database(ctx.env).keepitRevokeKey(ctx.user.id, input.id))
  }),
})
