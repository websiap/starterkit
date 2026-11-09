// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').AbsensiDb>
    AUTH_PEPPER: string
    FILES: R2Bucket
    SETTINGS_KEY: string
  }
}
