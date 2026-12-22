import { database } from '@/server/db'
import type { ClientConfig } from '../contract'
import { publicProcedure, router } from '../trpc'

export const config = router({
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
})
