// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').InfaqlinkDb>
    AUTH_PEPPER: string
    SETTINGS_KEY: string
    BRAND?: string
    DUITKU_MERCHANT_CODE?: string
    DUITKU_API_KEY?: string
    DUITKU_MODE?: string
    DUITKU_PAYMENT_METHOD?: string
  }
}
