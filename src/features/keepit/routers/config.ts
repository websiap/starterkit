import { database } from '@/server/db'
import { LANGUAGE } from '../ai'
import type { ClientConfig } from '../contract'
import { publicProcedure, router } from '../trpc'

export const config = router({
  clientConfig: publicProcedure.query(async ({ ctx }): Promise<ClientConfig> => {
    const settings = await database(ctx.env).publicSettings()
    const ai = settings['keepit.ai'] ?? false
    return {
      publicUrl: ctx.origin,
      publicApiUrl: `${ctx.origin}/api`,
      auth: { disableSignups: !settings['auth.publicSignup'], disablePasswordAuth: false, oauthAutoRedirect: false },
      turnstile: null,
      inference: { isConfigured: ai, inferredTagLang: LANGUAGE, enableAutoTagging: ai, enableAutoSummarization: ai },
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
