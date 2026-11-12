// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').Db>
    AUTH_PEPPER: string
    SETTINGS_KEY: string
    QR_SECRET: string
    GOOGLE_MAPS_API_KEY?: string
  }
}
