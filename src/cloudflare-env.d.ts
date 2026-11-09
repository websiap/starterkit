// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').RuangCmsDb>
    AUTH_PEPPER: string
    SETTINGS_KEY: string
  }
}
