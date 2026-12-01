// Worker bindings. Keep in sync with wrangler.jsonc and secrets (.dev.vars locally).
declare namespace Cloudflare {
  interface Env {
    DB: DurableObjectNamespace<import('./server/db').Db>
    AUTH_PEPPER: string
    SETTINGS_KEY: string
    /** Optional. When set, creating the first admin needs this code (set by the web installer; not in .dev.vars.example). */
    SETUP_CODE?: string
    /**
     * Optional. `<expiry, Unix seconds>.<random>`: lets its holder reset an admin's name and password once at /recover
     * (`bun run recovery-code`, or the web installer). Not in .dev.vars.example.
     */
    ADMIN_RECOVERY_CODE?: string
    /**
     * Optional. `<expiry, Unix seconds>.<64 hex>`: lets its holder download one full backup at /api/backup/export
     * without signing in (the web installer's "Backup sekarang"). Not in .dev.vars.example.
     */
    BACKUP_EXPORT_CODE?: string
  }
}
