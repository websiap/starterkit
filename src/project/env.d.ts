// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** AES-GCM key (64 hex characters) for the Cloudflare API tokens; read only inside the Durable Object. */
    CF_TOKEN_KEY: string
  }
}
