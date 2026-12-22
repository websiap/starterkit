// Routers of later phases that the app already asks: an empty answer of the right shape (docs/keepit/SPEC.md, "Stubs").
import { TRPCError } from '@trpc/server'
import { database } from '@/server/db'
import { authed, router } from '../trpc'

export const prompts = router({ list: authed.query((): never[] => []) })

/** Nothing is sold here: no tier, no limits. */
export const subscriptions = router({
  getSubscriptionStatus: authed.query(() => ({
    tier: 'free', manualTierName: null, status: null, startDate: null, endDate: null, hasActiveSubscription: false,
    paymentFailed: false, cancelAtPeriodEnd: false, provider: null, store: null,
  })),
  getQuotaUsage: authed.query(async ({ ctx }) => {
    const { numBookmarks, totalAssetSize } = await database(ctx.env).keepitStats(ctx.user.id)
    return { bookmarks: { used: numBookmarks, quota: null, unlimited: true }, storage: { used: totalAssetSize, quota: null, unlimited: true } }
  }),
  syncWithRevenueCat: authed.mutation((): void => { throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'In-app purchases are not configured on this server.' }) }),
})
