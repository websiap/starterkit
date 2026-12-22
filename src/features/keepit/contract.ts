// Shapes the Karakeep app expects (docs/keepit/SPEC.md, "Procedures"), written from the spec.

/** A new API key, with its secret. Over RPC the date is ISO text; a procedure answers it as a `Date`. */
export type CreatedApiKey = { id: string; name: string; key: string; createdAt: string; scopes: string[] }

export type WhoAmI = { id: string; name: string | null; email: string; image: string | null; localUser: boolean }

/** What this server can do. The app hides what is off. */
export type ClientConfig = {
  publicUrl: string
  publicApiUrl: string
  auth: { disableSignups: boolean; disablePasswordAuth: boolean; oauthAutoRedirect: boolean }
  turnstile: null
  inference: { isConfigured: boolean; inferredTagLang: string; enableAutoTagging: boolean; enableAutoSummarization: boolean }
  chat: { enabled: boolean }
  search: { semanticSearchEnabled: boolean; warmOnFocus: boolean }
  stripe: { isConfigured: boolean }
  crawler: { videoDownloadOnDemand: boolean }
  revenueCat: { isConfigured: boolean; purchasePlatforms: ('ios' | 'android')[] }
  legal: { termsOfServiceUrl?: string; privacyPolicyUrl?: string }
  problemReports: { enabled: boolean }
  disableNewReleaseCheck: boolean
}
