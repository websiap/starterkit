// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').MealHelperDb>
    CHAT: DurableObjectNamespace<import('./server/chat').Chat>
    FILES: R2Bucket
    AUTH_PEPPER: string
    /** Optional. When set it wins over the setting `ai.apiKey` and locks it in /admin/settings. */
    AI_API_KEY?: string
    SETTINGS_KEY: string
  }
}
