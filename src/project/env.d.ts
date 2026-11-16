// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    CHAT: DurableObjectNamespace<import('@/features/meals/chat').Chat>
    FILES: R2Bucket
    /** Optional. When set it wins over the setting `ai.apiKey` and locks it in /admin/settings. */
    AI_API_KEY?: string
  }
}
