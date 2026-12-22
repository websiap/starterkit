// The procedures the Karakeep app calls. Thin, like routes: parse with contract.ts, call `database(env).keepit...()`,
// shape the answer. docs/keepit/COMPAT.md lists every procedure and its status (compat.test.ts compares).
import { database } from '@/server/db'
import type { ClientConfig, WhoAmI } from './contract'
import { authed, publicProcedure, router } from './trpc'

export const appRouter = router({
  config: router({
    clientConfig: publicProcedure.query(async ({ ctx }): Promise<ClientConfig> => {
      const settings = await database(ctx.env).publicSettings()
      return {
        publicUrl: ctx.origin,
        publicApiUrl: `${ctx.origin}/api`,
        auth: { disableSignups: !settings['auth.publicSignup'], disablePasswordAuth: false, oauthAutoRedirect: false },
        turnstile: null,
        inference: { isConfigured: false, inferredTagLang: 'english', enableAutoTagging: false, enableAutoSummarization: false },
        chat: { enabled: false },
        search: { semanticSearchEnabled: false, warmOnFocus: false },
        stripe: { isConfigured: false },
        crawler: { videoDownloadOnDemand: false },
        revenueCat: { isConfigured: false, purchasePlatforms: [] },
        legal: {},
        problemReports: { enabled: false },
        disableNewReleaseCheck: true,
      }
    }),
  }),
  users: router({
    // Accounts sign in by email, so `username` is the email (ProjectConfig `login`).
    whoami: authed.query(({ ctx: { user } }): WhoAmI => ({
      id: String(user.id), name: user.display_name ?? null, email: user.username, image: user.avatar_url ?? null, localUser: true,
    })),
  }),
})

export type AppRouter = typeof appRouter
