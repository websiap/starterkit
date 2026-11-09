// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').GobizBridgeDb>
    AUTH_PEPPER: string
    /** Seals API secrets, callback secrets, and GoBiz tokens stored in the database. */
    DATA_KEY: string
    /** Encrypts secret settings (features/settings). A different key from DATA_KEY: merchant data stays sealed with DATA_KEY. */
    SETTINGS_KEY: string
    /** GoBiz portal build id sent as X-AppVersion (wrangler.jsonc vars). It moves; update it when logins start failing. */
    GOBIZ_APP_VERSION?: string
    /** Host for GoBiz /goid/* login and token calls (wrangler.jsonc vars). Default https://api.gobiz.co.id. */
    GOBIZ_AUTH_BASE?: string
  }
}
