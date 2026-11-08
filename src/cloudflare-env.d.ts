// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').GobizBridgeDb>
    AUTH_PEPPER: string
    /** Seals API secrets, callback secrets, and GoBiz tokens stored in the database. */
    DATA_KEY: string
  }
}
