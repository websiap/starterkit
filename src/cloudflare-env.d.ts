// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').MealHelperDb>
    CHAT: DurableObjectNamespace<import('./server/chat').Chat>
    FILES: R2Bucket
    AUTH_PEPPER: string
    /** OpenAI-compatible chat completions endpoint, e.g. https://example.com/v1 */
    AI_BASE_URL: string
    AI_API_KEY: string
    AI_MODEL: string
  }
}
