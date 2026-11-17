// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').Db>
    AUTH_PEPPER: string
    SETTINGS_KEY: string
    /** Optional. When set, creating the first admin needs this code (set by the web installer; not in .dev.vars.example). */
    SETUP_CODE?: string
  }
}
